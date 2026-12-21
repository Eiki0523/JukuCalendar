import { createContext, useContext } from 'react';
import type { AppData, CreditUse, Lesson, LessonKind, TestEvent } from './types.ts';

export interface LessonEditorInit {
  lesson?: Lesson; // 編集
  date?: string;
  start?: string;
  studentId?: string;
  kind?: LessonKind;
  koushuId?: string;
  /** 振替: この預かりコマを使って新しいコマを入れる */
  transferUses?: CreditUse[];
  /** 再振替: 振替のコマをさらに動かすとき、消す元の振替コマ */
  replacesLessonId?: string;
  /** 移動: lesson を振替にせず、そのまま別の日・時間へ動かす（回数は元の月のまま） */
  move?: boolean;
}

export interface TestEditorInit {
  test?: TestEvent;
  date?: string;
  studentId?: string;
}

export interface Ctx {
  data: AppData;
  update: (fn: (d: AppData) => AppData) => void;
  today: string;
  openStudent: (id: string) => void;
  openLessonEditor: (init: LessonEditorInit) => void;
  openTestEditor: (init: TestEditorInit) => void;
  jumpToDate: (date: string) => void;
  highlightId: string | null;
  setHighlightId: (id: string | null) => void;
}

export const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppCtx missing');
  return c;
}

/** 生徒の色のグリッドの列数 */
export const PALETTE_COLS = 12;

function hsl(h: number, sat: number, l: number): string {
  const a = (sat / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * 生徒の色（12列 × 10段 = 120色）。1段目は白〜黒、2段目から下は、濃い色 → 薄い色。
 * 列は色相（水色 → 青 → 紫 → ピンク → 赤 → オレンジ → 黄 → 緑）。
 */
export const PALETTE: string[] = (() => {
  const out: string[] = [];
  for (let i = 0; i < PALETTE_COLS; i++) {
    const v = Math.round(255 - (255 * i) / (PALETTE_COLS - 1)).toString(16).padStart(2, '0');
    out.push(`#${v}${v}${v}`);
  }
  const tones = [
    [100, 18], [100, 26], [95, 34], [90, 42], [85, 50], [85, 60], [85, 70], [85, 80], [85, 88],
  ];
  for (const [sat, l] of tones) {
    for (let c = 0; c < PALETTE_COLS; c++) out.push(hsl((190 + c * 30) % 360, sat, l));
  }
  return out;
})();

/** 新しい生徒に最初に割り当てる候補（白い背景で読みやすい濃さの段） */
export const DEFAULT_COLORS = PALETTE.slice(PALETTE_COLS * 4, PALETTE_COLS * 5);
