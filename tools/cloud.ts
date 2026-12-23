// PC（Claude）からクラウドの予定を見る・変える道具。予定やログインの情報はリポジトリの外（~/.jukucalendar）に置く
//   npm run cloud login            最初の1回だけ。ユーザー本人がメールとパスワードを打つ
//   npm run cloud show 2026-12-01 2026-12-31   予定を表示（最新を取り直す）
//   npm run cloud history 50       変更履歴
//   npm run cloud pull             最新を ~/.jukucalendar/data.json に書き出す → 編集 →
//   npm run cloud push [--yes]     変更点を表示。--yes で送る（履歴に Claude と残る）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../src/cloudConfig.ts';
import { applyPull, describeChange, groupHistory, keyOf, localChanges, type HistoryRow, type Row } from '../src/cloudCore.ts';
import { autoNotes, isTransfer, transferTargets, visibleLessons } from '../src/logic.ts';
import { emptyData, KIND_LABEL, type AppData } from '../src/types.ts';
import { addDays, longDate, todayKey } from '../src/date.ts';

const DIR = path.join(os.homedir(), '.jukucalendar');
const file = (n: string) => path.join(DIR, n);
fs.mkdirSync(DIR, { recursive: true });
const readJson = (n: string) => (fs.existsSync(file(n)) ? JSON.parse(fs.readFileSync(file(n), 'utf8')) : null);
const writeJson = (n: string, v: unknown) => fs.writeFileSync(file(n), JSON.stringify(v, null, 1), { mode: 0o600 });

const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    detectSessionInUrl: false,
    autoRefreshToken: false,
    persistSession: true,
    storage: {
      getItem: (k) => readJson('session.json')?.[k] ?? null,
      setItem: (k, v) => writeJson('session.json', { ...readJson('session.json'), [k]: v }),
      removeItem: (k) => writeJson('session.json', { ...readJson('session.json'), [k]: undefined }),
    },
  },
});

function ask(q: string, hidden = false): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((done) => {
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      done(a);
    });
    // 打ったパスワードを画面に出さない
    if (hidden) (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;
  });
}

async function pull(): Promise<{ data: AppData; base: Record<string, string> }> {
  const rows: (Row & { rev: number })[] = [];
  for (let rev = 0; ; rev = rows[rows.length - 1].rev) {
    const { data, error } = await db.from('records').select('kind,id,data,deleted,rev').gt('rev', rev).order('rev').limit(1000);
    if (error) throw new Error(error.message);
    rows.push(...(data as typeof rows));
    if (data.length < 1000) break;
  }
  return applyPull(emptyData(), {}, rows);
}

const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'login') {
  const email = await ask('メール: ');
  const password = await ask('パスワード（画面には出ません）: ', true);
  const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
  console.log(error ? `ログインできませんでした: ${error.message}` : 'ログインしました');
  process.exit(error ? 1 : 0);
}

const { data: auth } = await db.auth.getSession();
if (!auth.session) {
  console.error('ログインしていません。npm run cloud login を実行してください');
  process.exit(1);
}

if (cmd === 'show') {
  const from = args[0] ?? todayKey();
  const to = args[1] ?? addDays(from, 6);
  const { data } = await pull();
  const name = (id?: string) => data.students.find((s) => s.id === id)?.name ?? '?';
  for (const t of data.tests.filter((x) => x.startDate <= to && x.endDate >= from))
    console.log(`[テスト等] ${t.startDate}〜${t.endDate} ${t.studentId ? name(t.studentId) : ''} ${t.name} ${t.memo}`);
  const lessons = visibleLessons(data)
    .filter((l) => l.date >= from && l.date <= to)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  let day = '';
  for (const l of lessons) {
    if (l.date !== day) console.log(`\n${l.date} ${longDate((day = l.date))}`);
    const state = l.status === 'absent' ? (transferTargets(data, l.id).length ? '［振替済み・休み］' : '［振替未定］') : isTransfer(l) ? '［振替］' : '';
    console.log(`  ${l.start}〜${l.end} ${name(l.studentId)}（${KIND_LABEL[l.kind]}）${state} ${[...autoNotes(data, l), l.note].filter(Boolean).join(' / ')}`);
  }
} else if (cmd === 'history') {
  const { data: rows, error } = await db.from('history').select('id,at,tx,actor,kind,record_id,before,after').order('id', { ascending: false }).limit(Number(args[0] ?? 100));
  if (error) throw new Error(error.message);
  const { data } = await pull();
  for (const g of groupHistory(rows as HistoryRow[], data.students))
    console.log(`${new Date(g.at).toLocaleString('ja-JP')} [${g.actor === 'claude' ? 'Claude' : '本人'}]\n  ${g.lines.join('\n  ')}`);
} else if (cmd === 'pull') {
  const got = await pull();
  writeJson('data.json', got.data);
  writeJson('base.json', got.base);
  console.log(`${file('data.json')} に書き出しました（生徒${got.data.students.length}人・コマ${got.data.lessons.length}件）`);
} else if (cmd === 'push') {
  const edited = readJson('data.json') as AppData;
  const base = readJson('base.json') as Record<string, string>;
  const changes = localChanges(edited, base);
  const now = await pull();
  // pull のあとに本人がアプリで変えたものは上書きしない
  const clash = changes.filter((c) => base[keyOf(c.kind, c.id)] !== now.base[keyOf(c.kind, c.id)]);
  if (clash.length) {
    console.error(`pull のあとに本人が変えたものと重なっています（${clash.length}件）。pull からやり直してください`);
    process.exit(1);
  }
  const old = (c: Row) => (now.data[c.kind] as unknown as { id: string }[]).find((x) => x.id === c.id) ?? null;
  for (const c of changes) {
    const h = { id: 0, at: '', tx: 0, actor: 'claude', kind: c.kind, record_id: c.id, before: old(c), after: c.deleted ? null : c.data } as HistoryRow;
    console.log(describeChange(h, edited.students) ?? `${c.kind} ${c.id} の細かい変更`);
  }
  if (!args.includes('--yes')) {
    console.log(`\n${changes.length}件。まだ送っていません（--yes で送る）`);
  } else if (changes.length) {
    const { error } = await db.from('records').upsert(changes.map((r) => ({ ...r, actor: 'claude' })), { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(error.message);
    fs.rmSync(file('data.json'));
    fs.rmSync(file('base.json'));
    console.log(`\n${changes.length}件を送りました`);
  }
} else {
  console.log('使い方: npm run cloud login | show [開始日] [終了日] | history [件数] | pull | push [--yes]');
}
