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

/** 生徒の色（6列 × 5段）。白い背景で文字が読める濃さにしてある */
export const PALETTE = [
  '#e8383d', '#f06a3c', '#f08300', '#e0a100', '#c9b400', '#8fae1b',
  '#f07c86', '#ff5c8a', '#ff6fb5', '#e05cc4', '#c158d6', '#9b4fd1',
  '#7b5cd6', '#5b6fe0', '#3d5fc4', '#1f6fd6', '#1f8fd6', '#1aa3c8',
  '#139fa8', '#14a38b', '#1a9e6a', '#3a9e3a', '#6aa82e', '#4f7a28',
  '#b5651d', '#8d6e4f', '#a0526d', '#5c6b7a', '#2f4f7a', '#222222',
];
