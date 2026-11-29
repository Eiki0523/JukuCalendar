import holiday_jp from '@holiday-jp/holiday_jp';
import type { AppData, KoushuPack, Lesson, Student } from './types.ts';
import { SEASON_ICON } from './types.ts';
import { isTransfer } from './logic.ts';

export function holidayName(date: string): string | undefined {
  const name = (holiday_jp.holidays as Record<string, { name: string }>)[date]?.name;
  // 「勤労感謝の日 振替休日」→「振替休日」
  return name?.includes('振替休日') ? '振替休日' : name;
}

export interface Derived {
  /** 表示するコマ（退塾後のコマを除く） */
  lessons: Lesson[];
  students: Map<string, Student>;
  packs: Map<string, KoushuPack>;
  conflicts: Set<string>;
  koushuIndex: Map<string, number>;
}

/** カレンダーに出す名前の前のマーク（❗ 🔁 ➕ ⛄3/10 💻） */
export function lessonMarks(l: Lesson, d: Derived): string {
  const s = d.students.get(l.studentId);
  let marks = '';
  if (d.conflicts.has(l.id)) marks += '❗';
  if (l.status === 'scheduled' && isTransfer(l)) marks += '🔁';
  if (l.kind === 'extra') marks += '➕';
  if (l.kind === 'koushu') {
    const pack = l.koushuId ? d.packs.get(l.koushuId) : undefined;
    const idx = d.koushuIndex.get(l.id);
    if (pack) marks += `${SEASON_ICON[pack.season]}${idx ? `${idx}/${pack.count}` : ''}`;
  }
  if (s?.online) marks += '💻';
  return marks;
}

export function studentName(data: AppData, id: string | undefined): string {
  if (!id) return '';
  return data.students.find((s) => s.id === id)?.name ?? '(削除された生徒)';
}

/** 背景用に色を薄める */
export function tint(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
