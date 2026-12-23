// クラウド同期の計算部分（通信なし・テストあり）。アプリと tools/cloud.ts の両方から使う
import type { AppData, Lesson, Student } from './types.ts';
import { shortDate, WEEKDAY_JA } from './date.ts';

export const KINDS = ['students', 'rules', 'lessons', 'koushu', 'tests'] as const;
export type Kind = (typeof KINDS)[number];

export interface Row {
  kind: Kind;
  id: string;
  data: Record<string, unknown>;
  deleted: boolean;
}
export interface PulledRow extends Row {
  rev: number;
}

/** 前回そろえたときの、1件ごとの内容の印。今の内容と比べて「この端末で変えたもの」を見つける */
export type Base = Record<string, string>;

export const keyOf = (kind: Kind, id: string) => `${kind}/${id}`;

/** 項目の順番に左右されない文字列（クラウドから戻ると項目の順番が変わる） */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 内容の印（53bit のハッシュ。端末の保存容量を使いすぎないよう、内容そのものは持たない） */
export function hashOf(v: unknown): string {
  const s = canon(v);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const listOf = (d: AppData, k: Kind) => d[k] as unknown as (Record<string, unknown> & { id: string })[];

/** この端末で変えた（まだ送っていない）もの */
export function localChanges(data: AppData, base: Base): Row[] {
  const out: Row[] = [];
  const seen = new Set<string>();
  for (const kind of KINDS) {
    for (const item of listOf(data, kind)) {
      const key = keyOf(kind, item.id);
      seen.add(key);
      if (base[key] !== hashOf(item)) out.push({ kind, id: item.id, data: item, deleted: false });
    }
  }
  for (const key of Object.keys(base)) {
    if (seen.has(key)) continue;
    const i = key.indexOf('/');
    out.push({ kind: key.slice(0, i) as Kind, id: key.slice(i + 1), data: {}, deleted: true });
  }
  return out;
}

/** 送り終わったものを「そろえた」ことにする */
export function markSynced(base: Base, rows: Row[]): Base {
  const next = { ...base };
  for (const r of rows) {
    if (r.deleted) delete next[keyOf(r.kind, r.id)];
    else next[keyOf(r.kind, r.id)] = hashOf(r.data);
  }
  return next;
}

/** クラウドの変更を取り込む。同じものをこの端末でも変えていたら、この端末の方を残す（このあと送られる） */
export function applyPull(data: AppData, base: Base, rows: Row[]): { data: AppData; base: Base } {
  if (rows.length === 0) return { data, base };
  const next = { ...data };
  for (const kind of KINDS) {
    const mine = rows.filter((r) => r.kind === kind);
    if (mine.length === 0) continue;
    const items = new Map(listOf(data, kind).map((x) => [x.id, x]));
    for (const r of mine) {
      const cur = items.get(r.id);
      const known = base[keyOf(kind, r.id)];
      const dirty = cur ? hashOf(cur) !== known : known !== undefined;
      if (dirty) continue;
      if (r.deleted) items.delete(r.id);
      else items.set(r.id, r.data as Record<string, unknown> & { id: string });
    }
    (next as unknown as Record<Kind, unknown>)[kind] = [...items.values()];
  }
  return { data: next, base: markSynced(base, rows) };
}

// ---------------------------------------------------------------- 変更履歴の文章

export interface HistoryRow {
  id: number;
  at: string;
  tx: number;
  actor: string;
  kind: Kind;
  record_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

const when = (l: Lesson) => `${shortDate(l.date)} ${l.start}〜${l.end}`;

/** 履歴1件を日本語にする。見た目に関係しない変更は null */
export function describeChange(h: HistoryRow, students: Pick<Student, 'id' | 'name'>[]): string | null {
  const x = (h.after ?? h.before ?? {}) as Record<string, unknown>;
  const nameOf = (id: unknown) => students.find((s) => s.id === id)?.name ?? '(不明な生徒)';
  const verb = !h.before ? 'を追加' : !h.after ? 'を削除' : 'を変更';
  switch (h.kind) {
    case 'lessons': {
      const b = h.before as unknown as Lesson | null;
      const a = h.after as unknown as Lesson | null;
      const who = nameOf(x.studentId);
      if (!b || !a) return `${who} ${when((a ?? b)!)} ${a?.transfer ? 'に振替を追加' : verb}`;
      const parts: string[] = [];
      if (b.status !== a.status) parts.push(a.status === 'absent' ? 'をお休み（振替）に' : 'のお休みを取り消し');
      if (when(b) !== when(a)) parts.push(`→ ${when(a)} に変更`);
      if (b.note !== a.note) parts.push(`メモを「${b.note}」→「${a.note}」に`);
      return parts.length ? `${who} ${when(b)} ${parts.join('、')}` : null;
    }
    case 'rules': {
      const r = x as { studentId: string; weekday: number; start: string; perMonth: number };
      const text = (v: Record<string, unknown>) => `毎週${WEEKDAY_JA[v.weekday as number]}曜 ${v.start} 月${v.perMonth}回`;
      if (h.before && h.after) {
        const same = text(h.before) === text(h.after) && ['minutes', 'fromDate', 'untilDate'].every((k) => h.before![k] === h.after![k]);
        return same ? null : `${nameOf(r.studentId)} の通常授業 ${text(h.before)} → ${text(h.after)}`;
      }
      return `${nameOf(r.studentId)} の通常授業（${text(x)}）${verb}`;
    }
    case 'students':
      if (h.before && h.after) {
        if (!h.before.archived !== !h.after.archived) return `${x.name} を${h.after.archived ? '退塾に' : '通塾中に戻した'}`;
        if (h.before.name !== h.after.name) return `生徒の名前 ${h.before.name} → ${h.after.name}`;
      }
      return `生徒 ${x.name} ${h.before && h.after ? 'の情報' : ''}${verb}`;
    case 'koushu':
      return `${nameOf(x.studentId)} の講習（${x.year}年・${x.count}コマ）${verb}`;
    case 'tests':
      return `${x.studentId ? `${nameOf(x.studentId)} の` : ''}${x.name}（${shortDate(String(x.startDate))}）${verb}`;
  }
}

export interface HistoryGroup {
  key: number;
  at: string;
  actor: string;
  lines: string[];
}

/** 同じ操作で変わったものをまとめる（新しい順のまま） */
export function groupHistory(rows: HistoryRow[], students: Pick<Student, 'id' | 'name'>[]): HistoryGroup[] {
  const map = new Map<number, HistoryGroup>();
  for (const h of rows) {
    const line = describeChange(h, students);
    if (!line) continue;
    const g = map.get(h.tx) ?? { key: h.tx, at: h.at, actor: h.actor, lines: [] };
    g.lines.push(line);
    map.set(h.tx, g);
  }
  return [...map.values()];
}
