import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppData } from './types.ts';
import { SUPABASE_KEY, SUPABASE_URL } from './cloudConfig.ts';
import { applyPull, localChanges, markSynced, type Base, type HistoryRow, type PulledRow } from './cloudCore.ts';
import { emptyData } from './types.ts';

const SYNC_KEY = 'jukucalendar:sync';
const PAGE = 1000;
const CHUNK = 500;

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { detectSessionInUrl: false },
});

interface SyncState {
  userId: string;
  lastRev: number;
  base: Base;
}

function loadSync(): SyncState | null {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as SyncState | null;
  } catch {
    return null;
  }
}
const saveSync = (s: SyncState) => localStorage.setItem(SYNC_KEY, JSON.stringify(s));

export async function pullRows(db: SupabaseClient, afterRev: number): Promise<PulledRow[]> {
  const out: PulledRow[] = [];
  let rev = afterRev;
  for (;;) {
    const { data, error } = await db.from('records').select('kind,id,data,deleted,rev').gt('rev', rev).order('rev').limit(PAGE);
    if (error) throw new Error(error.message);
    out.push(...(data as PulledRow[]));
    if (data.length < PAGE) return out;
    rev = out[out.length - 1].rev;
  }
}

export async function fetchHistory(before?: number): Promise<HistoryRow[]> {
  let q = supabase.from('history').select('id,at,tx,actor,kind,record_id,before,after').order('id', { ascending: false }).limit(300);
  if (before) q = q.lt('id', before);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as HistoryRow[];
}

export interface Cloud {
  email: string | null;
  status: 'off' | 'syncing' | 'ok' | 'error';
  lastSyncAt: Date | null;
  error: string | null;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  syncNow: () => void;
}

/**
 * クラウドとの同期。ログインしていなければ何もしない（これまでどおり端末の中だけ）。
 * 取り込み → 送信 の順。変えたとき・開いたとき・戻ったとき・電波が戻ったとき・1分ごとに動く。
 */
export function useCloud(
  data: AppData,
  latest: RefObject<AppData>,
  commit: (fn: (d: AppData) => AppData) => void,
): Cloud {
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [status, setStatus] = useState<Cloud['status']>('off');
  const [error, setError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const busy = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const u = session?.user;
      setUser((cur) => (cur?.id === u?.id ? cur : u ? { id: u.id, email: u.email ?? '' } : null));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const run = useCallback(async () => {
    if (!user) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    setStatus('syncing');
    try {
      let st = loadSync();
      // 端末のデータだけが消えていたら、「全部消した」と勘違いして送らないよう、最初から取り直す
      const lost = st && latest.current.students.length === 0 && Object.keys(st.base).length > 0;
      const first = !st || st.userId !== user.id || lost;
      if (first) st = { userId: user.id, lastRev: 0, base: {} };
      const rows = await pullRows(supabase, st!.lastRev);
      const cloudEmpty = first && rows.length === 0;
      if (first && !cloudEmpty && latest.current.students.length > 0) {
        if (!confirm('クラウドに予定があります。この端末の予定を、クラウドの予定に置き換えます。\n（この端末の今の予定は使われなくなります）\n\n続けますか？')) {
          await supabase.auth.signOut({ scope: 'local' });
          return;
        }
        commit((d) => ({ ...emptyData(), settings: d.settings }));
      }
      const pulled = st!;
      let base = pulled.base;
      commit((d) => {
        const m = applyPull(d, base, rows);
        base = m.base;
        return m.data;
      });
      // 予定を保存してから印を保存する（逆だと、途中で落ちたとき古い予定を「変更」として送ってしまう）
      const lastRev = rows.length ? rows[rows.length - 1].rev : pulled.lastRev;
      saveSync({ userId: user.id, lastRev, base });

      const changes = localChanges(latest.current, base);
      for (let i = 0; i < changes.length; i += CHUNK) {
        const part = changes.slice(i, i + CHUNK);
        const { error: e } = await supabase
          .from('records')
          .upsert(part.map((r) => ({ ...r, actor: cloudEmpty ? 'import' : 'app' })), { onConflict: 'user_id,kind,id' });
        if (e) throw new Error(e.message);
        base = markSynced(base, part);
        saveSync({ userId: user.id, lastRev, base });
      }
      setStatus('ok');
      setError(null);
      setLastSyncAt(new Date());
    } catch (e) {
      setStatus('error');
      setError(navigator.onLine ? (e as Error).message : '電波がありません。つながったら自動で送ります');
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        setTimeout(() => runRef.current(), 0);
      }
    }
  }, [user, latest, commit]);
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!user) {
      setStatus('off');
      return;
    }
    runRef.current();
    const wake = () => document.visibilityState === 'visible' && runRef.current();
    const t = setInterval(wake, 60_000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [user]);

  // 予定を変えたら、少し待ってまとめて送る
  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => runRef.current(), 1200);
    return () => clearTimeout(t);
  }, [data, user]);

  return {
    email: user?.email ?? null,
    status,
    lastSyncAt,
    error,
    signIn: async (email, password) => {
      const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (!e) return null;
      return e.message === 'Invalid login credentials' ? 'メールかパスワードが違います' : e.message;
    },
    signOut: async () => {
      await supabase.auth.signOut({ scope: 'local' });
    },
    syncNow: () => runRef.current(),
  };
}
