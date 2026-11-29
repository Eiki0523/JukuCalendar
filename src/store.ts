import { useCallback, useEffect, useState } from 'react';
import { emptyData, type AppData } from './types.ts';
import { ensureGenerated } from './logic.ts';
import { addMonths, monthOf, toKey, todayKey } from './date.ts';

const KEY = 'jukucalendar:data';
const SNAP_KEY = 'jukucalendar:snapshots';
const MAX_SNAPSHOTS = 7;

/** カレンダーで表示する範囲の終わり（この月まで授業を自動作成する） */
export const horizonMonth = () => addMonths(monthOf(todayKey()), 24);

export function isAppData(v: unknown): v is AppData {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return (
    d.version === 1 &&
    ['students', 'rules', 'lessons', 'koushu', 'tests'].every((k) => Array.isArray(d[k])) &&
    typeof d.settings === 'object'
  );
}

function load(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isAppData(parsed)) return parsed;
    }
  } catch {
    /* 壊れていたら空で始める（スナップショットから戻せる） */
  }
  return emptyData();
}

export interface Snapshot {
  savedAt: string;
  data: AppData;
}

export function listSnapshots(): Snapshot[] {
  try {
    const raw = localStorage.getItem(SNAP_KEY);
    return raw ? (JSON.parse(raw) as Snapshot[]) : [];
  } catch {
    return [];
  }
}

/**
 * 1日1回、自動でスナップショットを残す（直近7日分）。
 * その日に最初に開いたときの状態を残し、あとからの操作では上書きしない（間違えた操作の前に戻れるように）。
 */
function snapshotDaily(data: AppData) {
  const snaps = listSnapshots();
  const now = new Date();
  if (snaps[0] && toKey(new Date(snaps[0].savedAt)) === toKey(now)) return;
  snaps.unshift({ savedAt: now.toISOString(), data });
  try {
    localStorage.setItem(SNAP_KEY, JSON.stringify(snaps.slice(0, MAX_SNAPSHOTS)));
  } catch {
    /* 容量オーバーのときはスナップショットを諦める */
  }
}

export function useAppData() {
  const [data, setData] = useState<AppData>(() => ensureGenerated(load(), horizonMonth()));
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      setSaveError(null);
    } catch (e) {
      setSaveError(String(e));
    }
    snapshotDaily(data);
  }, [data]);

  useEffect(() => {
    // ブラウザに「勝手に消さないで」とお願いする
    navigator.storage?.persist?.().catch(() => undefined);
  }, []);

  const update = useCallback((fn: (d: AppData) => AppData) => {
    setData((d) => ensureGenerated(fn(d), horizonMonth()));
  }, []);

  return { data, update, saveError };
}

export function exportBackup(data: AppData): AppData {
  const stamp = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const name = `jukucalendar-backup-${stamp.getFullYear()}${p(stamp.getMonth() + 1)}${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}.json`;
  const next = { ...data, settings: { ...data.settings, lastExportAt: stamp.toISOString() } };
  const blob = new Blob([JSON.stringify(next, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return next;
}

export async function readBackupFile(file: File): Promise<AppData> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!isAppData(parsed)) throw new Error('JukuCalendarのバックアップファイルではないようです');
  return parsed;
}
