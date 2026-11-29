// 日付はすべてローカル時刻の 'YYYY-MM-DD' 文字列で扱う

const pad = (n: number) => String(n).padStart(2, '0');

export function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayKey(): string {
  return toKey(new Date());
}

export function addDays(key: string, days: number): string {
  const d = fromKey(key);
  d.setDate(d.getDate() + days);
  return toKey(d);
}

export function monthOf(key: string): string {
  return key.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysInMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const out: string[] = [];
  for (let d = 1; d <= last; d++) out.push(`${y}-${pad(m)}-${pad(d)}`);
  return out;
}

export function weekday(key: string): number {
  return fromKey(key).getDay();
}

/** その日を含む週の日曜日 */
export function weekStart(key: string): string {
  return addDays(key, -weekday(key));
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number): string {
  const clamped = Math.max(0, Math.min(min, 24 * 60 - 1));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

export function addMinutes(hhmm: string, min: number): string {
  return fromMinutes(toMinutes(hhmm) + min);
}

export function duration(start: string, end: string): number {
  return toMinutes(end) - toMinutes(start);
}

export const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

/** 10/28 */
export function shortDate(key: string): string {
  const d = fromKey(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 10月28日 (水) */
export function longDate(key: string): string {
  const d = fromKey(key);
  return `${d.getMonth() + 1}月${d.getDate()}日 (${WEEKDAY_JA[d.getDay()]})`;
}
