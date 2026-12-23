import type { AppData, KoushuPack, Lesson, WeeklyRule } from './types.ts';
import {
  addMinutes,
  addMonths,
  daysInMonth,
  duration,
  monthOf,
  shortDate,
  toMinutes,
  weekday,
} from './date.ts';

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const lessonDuration = (l: Lesson) => duration(l.start, l.end);

// ---------------------------------------------------------------- 毎週の授業の自動作成

/**
 * ルールから授業を自動作成する。月ごとに「その曜日の最初から perMonth 回」だけ作るので、
 * 5週目には入らない。作成済みの月（generatedThrough まで）は触らない。
 */
export function generateForRule(rule: WeeklyRule, lessons: Lesson[], throughMonth: string): {
  created: Lesson[];
  generatedThrough: string;
} {
  const created: Lesson[] = [];
  // どの端末で作っても同じコマになるよう、ID はルールと日付から決める（クラウド同期で二重にならない）
  const usedIds = new Set(lessons.map((l) => l.id));
  const idFor = (date: string) => (usedIds.has(`${rule.id}:${date}`) ? newId() : `${rule.id}:${date}`);
  const startMonth = rule.generatedThrough
    ? addMonths(rule.generatedThrough, 1)
    : monthOf(rule.fromDate);
  const minDate = rule.regenFrom && rule.regenFrom > rule.fromDate ? rule.regenFrom : rule.fromDate;
  const lastMonth =
    rule.untilDate && monthOf(rule.untilDate) < throughMonth ? monthOf(rule.untilDate) : throughMonth;

  for (let m = startMonth; m <= lastMonth; m = addMonths(m, 1)) {
    const existing = lessons.filter((l) => l.ruleId === rule.id && l.quotaMonth === m);
    // 消したコマ（skipDates）もその月の1回として数える。数えないと、ルールを変えたときに別の日へ補充されてしまう
    const skipped = rule.skipDates.filter((d) => monthOf(d) === m && !existing.some((l) => l.date === d)).length;
    let need = rule.perMonth - existing.length - skipped;
    if (need <= 0) continue;
    // 移動したコマの元の日（history）にも作らない。作ると、ルールを変えたときに元の日へ復活してしまう
    const taken = new Set(existing.flatMap((l) => [l.date, ...(l.history ?? [])]));
    for (const date of daysInMonth(m)) {
      if (need <= 0) break;
      if (weekday(date) !== rule.weekday) continue;
      if (date < minDate) continue;
      if (rule.untilDate && date > rule.untilDate) continue;
      if (taken.has(date) || rule.skipDates.includes(date)) continue;
      created.push({
        id: idFor(date),
        studentId: rule.studentId,
        date,
        start: rule.start,
        end: addMinutes(rule.start, rule.minutes),
        kind: 'regular',
        status: 'scheduled',
        ruleId: rule.id,
        quotaMonth: m,
        creditUses: [],
        note: '',
      });
      need--;
    }
  }
  const generatedThrough =
    lastMonth >= startMonth ? lastMonth : (rule.generatedThrough ?? addMonths(startMonth, -1));
  return { created, generatedThrough };
}

/** 全ルールについて throughMonth まで授業を作る */
export function ensureGenerated(data: AppData, throughMonth: string): AppData {
  let lessons = data.lessons;
  let changed = false;
  const rules = data.rules.map((rule) => {
    if (rule.generatedThrough && rule.generatedThrough >= throughMonth) return rule;
    const { created, generatedThrough } = generateForRule(rule, lessons, throughMonth);
    if (created.length === 0 && generatedThrough === rule.generatedThrough) return rule;
    changed = true;
    lessons = lessons.concat(created);
    return { ...rule, generatedThrough };
  });
  return changed ? { ...data, rules, lessons } : data;
}

/** 手を付けていない未来の自動作成コマか（ルール変更時に作り直してよいもの） */
export function isUntouchedFuture(l: Lesson, ruleId: string, today: string): boolean {
  return (
    l.ruleId === ruleId &&
    l.date >= today &&
    l.status === 'scheduled' &&
    !l.edited &&
    l.creditUses.length === 0 &&
    l.note === ''
  );
}

/** ルールを変更したとき: 未来の未変更コマを消して、今日以降を作り直す */
export function applyRuleChange(data: AppData, rule: WeeklyRule, today: string, throughMonth: string): AppData {
  const lessons = data.lessons.filter((l) => !isUntouchedFuture(l, rule.id, today));
  const reset: WeeklyRule = {
    ...rule,
    generatedThrough: addMonths(monthOf(today), -1),
    regenFrom: today,
  };
  if (reset.generatedThrough! < monthOf(rule.fromDate)) {
    reset.generatedThrough = undefined;
  }
  const exists = data.rules.some((r) => r.id === rule.id);
  const rules = exists ? data.rules.map((r) => (r.id === rule.id ? reset : r)) : [...data.rules, reset];
  return ensureGenerated({ ...data, rules, lessons }, throughMonth);
}

export function removeRule(data: AppData, ruleId: string, today: string): AppData {
  return {
    ...data,
    rules: data.rules.filter((r) => r.id !== ruleId),
    lessons: data.lessons.filter((l) => !isUntouchedFuture(l, ruleId, today)),
  };
}

/** コマを削除。自動作成コマなら、その日付を作り直しで復活させない */
export function deleteLesson(data: AppData, lessonId: string): AppData {
  const target = data.lessons.find((l) => l.id === lessonId);
  if (!target) return data;
  // 移動したコマは、もともと自動作成された日で覚える（元の日への復活や、別の月の回数が減るのを防ぐ）
  const skipDate = target.history?.[0] ?? target.date;
  const rules = target.ruleId
    ? data.rules.map((r) =>
        r.id === target.ruleId && !r.skipDates.includes(skipDate)
          ? { ...r, skipDates: [...r.skipDates, skipDate] }
          : r,
      )
    : data.rules;
  return { ...data, rules, lessons: data.lessons.filter((l) => l.id !== lessonId) };
}

// ---------------------------------------------------------------- 預かりコマ（振替）

export interface Credit {
  lesson: Lesson; // 振替元（status: absent）
  total: number;
  used: number;
  remaining: number;
}

/** 生徒の預かりコマ一覧。excludeLessonId のコマが使っている分は使っていないものとして数える */
export function creditsFor(data: AppData, studentId: string, excludeLessonId?: string): Credit[] {
  const usedBy = new Map<string, number>();
  for (const l of data.lessons) {
    if (l.id === excludeLessonId) continue;
    for (const u of l.creditUses) usedBy.set(u.fromLessonId, (usedBy.get(u.fromLessonId) ?? 0) + u.minutes);
  }
  return data.lessons
    .filter((l) => l.studentId === studentId && l.status === 'absent')
    .map((lesson) => {
      const total = lessonDuration(lesson);
      const used = usedBy.get(lesson.id) ?? 0;
      return { lesson, total, used, remaining: Math.max(0, total - used) };
    })
    .sort((a, b) => (a.lesson.date + a.lesson.start).localeCompare(b.lesson.date + b.lesson.start));
}

/** 振替元のコマを使っている振替先のコマ */
export function transferTargets(data: AppData, absentLessonId: string): Lesson[] {
  return data.lessons
    .filter((l) => l.creditUses.some((u) => u.fromLessonId === absentLessonId))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** 振替のコマか（振替として入れた、または預かりコマでコマ全体をまかなっている） */
export function isTransfer(l: Lesson): boolean {
  const used = l.creditUses.reduce((s, u) => s + u.minutes, 0);
  return used > 0 && (!!l.transfer || used >= lessonDuration(l));
}

/** 通常コマが「その月の何コマ目」か（振替・振替未定のコマも数える） */
export function regularIndex(data: AppData, l: Lesson): number | undefined {
  if (l.kind !== 'regular' || !l.quotaMonth) return undefined;
  const same = data.lessons
    .filter((x) => x.studentId === l.studentId && x.kind === 'regular' && x.quotaMonth === l.quotaMonth)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const i = same.findIndex((x) => x.id === l.id);
  return i >= 0 ? i + 1 : undefined;
}

/** 「12月3コマ目」 */
export function regularLabel(data: AppData, l: Lesson): string | undefined {
  const i = regularIndex(data, l);
  return i && l.quotaMonth ? `${Number(l.quotaMonth.slice(5))}月${i}コマ目` : undefined;
}

/** その月の何コマ目か / その月のコマ数（名前の横の「12月 3/4」） */
export function regularCount(data: AppData, l: Lesson): { month: number; index: number; total: number } | undefined {
  const i = regularIndex(data, l);
  if (!i || !l.quotaMonth) return undefined;
  const total = data.lessons.filter(
    (x) => x.studentId === l.studentId && x.kind === 'regular' && x.quotaMonth === l.quotaMonth,
  ).length;
  return { month: Number(l.quotaMonth.slice(5)), index: i, total };
}

/** 自動で付く備考（例: 「12/16（12月3コマ目）分の振替」「10/28振替分から30分吸収」）。何コマ目かは regularCount で名前の横に出す */
export function autoNotes(data: AppData, l: Lesson): string[] {
  const byId = new Map(data.lessons.map((x) => [x.id, x]));
  const srcLabel = (id: string) => {
    const src = byId.get(id);
    if (!src) return '(削除済み)';
    const r = regularLabel(data, src);
    return r ? `${shortDate(src.date)}（${r}）` : shortDate(src.date);
  };
  const moved = l.history?.length ? `（${l.history.map(shortDate).join('→')}から変更）` : '';
  if (isTransfer(l)) {
    return [`${l.creditUses.map((u) => srcLabel(u.fromLessonId)).join('・')}分の振替${moved}`];
  }
  const out: string[] = [];
  // 「移動」ボタンで日を動かしたコマ
  if (l.history?.length) out.push(`${l.history.map(shortDate).join('→')}から移動`);
  for (const u of l.creditUses) out.push(`${srcLabel(u.fromLessonId)}振替分から${u.minutes}分吸収`);
  return out;
}

/** 退塾した生徒の、退塾日以降のコマは表示しない */
export function visibleLessons(data: AppData): Lesson[] {
  const gone = new Map(
    data.students.filter((s) => s.archived).map((s) => [s.id, s.archivedAt ?? '0000-00-00']),
  );
  if (gone.size === 0) return data.lessons;
  return data.lessons.filter((l) => {
    const from = gone.get(l.studentId);
    return from === undefined || l.date < from;
  });
}

// ---------------------------------------------------------------- 帯（テスト期間・祝日）

export interface BandItem {
  id: string;
  startDate: string;
  endDate: string;
}

export interface BandSegment<T extends BandItem> {
  item: T;
  col: number; // 0=日曜
  span: number;
  lane: number;
  isStart: boolean; // 本当の開始日か（前の週から続いていない）
  isEnd: boolean;
}

/** 1週間分の帯を、重ならないように段（lane）に並べる */
export function layoutWeekBands<T extends BandItem>(weekStartDate: string, items: T[]): { segments: BandSegment<T>[]; lanes: number } {
  const weekEnd = addDaysKey(weekStartDate, 6);
  const inWeek = items
    .filter((it) => it.startDate <= weekEnd && it.endDate >= weekStartDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
  const laneEnds: number[] = []; // 各段で最後に使った列
  const segments: BandSegment<T>[] = [];
  for (const item of inWeek) {
    const s = item.startDate < weekStartDate ? weekStartDate : item.startDate;
    const e = item.endDate > weekEnd ? weekEnd : item.endDate;
    const col = dayDiff(weekStartDate, s);
    const span = dayDiff(s, e) + 1;
    let lane = laneEnds.findIndex((end) => end < col);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(-1);
    }
    laneEnds[lane] = col + span - 1;
    segments.push({ item, col, span, lane, isStart: item.startDate >= weekStartDate, isEnd: item.endDate <= weekEnd });
  }
  return { segments, lanes: laneEnds.length };
}

function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function dayDiff(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

// ---------------------------------------------------------------- 時間の重なり

export function overlaps(a: { start: string; end: string }, b: { start: string; end: string }): boolean {
  return toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

/** 同じ日に時間が重なっている（予定どおりの）コマ */
export function findConflicts(
  data: AppData,
  cand: { id?: string; date: string; start: string; end: string },
): Lesson[] {
  return visibleLessons(data).filter(
    (l) => l.id !== cand.id && l.status === 'scheduled' && l.date === cand.date && overlaps(l, cand),
  );
}

/** これ以下の空き時間しかないと警告する（分） */
export const TIGHT_GAP_MIN = 5;

/** 重なってはいないが、前後のコマとの空きが TIGHT_GAP_MIN 分以下のコマ */
export function findTightNeighbors(
  data: AppData,
  cand: { id?: string; date: string; start: string; end: string },
): Lesson[] {
  return visibleLessons(data).filter((l) => {
    if (l.id === cand.id || l.status !== 'scheduled' || l.date !== cand.date || overlaps(l, cand)) return false;
    const gap = Math.max(toMinutes(l.start) - toMinutes(cand.end), toMinutes(cand.start) - toMinutes(l.end));
    return gap <= TIGHT_GAP_MIN;
  });
}

/** 重なりのあるコマIDの集合（表示用） */
export function conflictIds(lessons: Lesson[]): Set<string> {
  const ids = new Set<string>();
  const byDate = new Map<string, Lesson[]>();
  for (const l of lessons) {
    if (l.status !== 'scheduled') continue;
    const arr = byDate.get(l.date) ?? [];
    arr.push(l);
    byDate.set(l.date, arr);
  }
  for (const arr of byDate.values()) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        if (overlaps(arr[i], arr[j])) {
          ids.add(arr[i].id);
          ids.add(arr[j].id);
        }
      }
    }
  }
  return ids;
}

// ---------------------------------------------------------------- 講習

/** 講習コマの「何コマ目 / 購入コマ数」（予定どおりのコマを日付順に数える。名前の横の「冬期 1/9」） */
export function koushuCount(data: AppData, l: Lesson): { pack: KoushuPack; index: number; total: number } | undefined {
  const pack = data.koushu.find((k) => k.id === l.koushuId);
  if (!pack || l.kind !== 'koushu' || l.status !== 'scheduled') return undefined;
  const index = data.lessons
    .filter((x) => x.koushuId === pack.id && x.status === 'scheduled')
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .findIndex((x) => x.id === l.id);
  return index >= 0 ? { pack, index: index + 1, total: pack.count } : undefined;
}

export interface KoushuStats {
  pack: KoushuPack;
  done: number; // 実施済み
  planned: number; // 予定あり（今日以降）
  pending: number; // 振替未定
  unscheduled: number; // まだ入れていない（購入数 − 実施 − 予定）
}

export function koushuStats(data: AppData, pack: KoushuPack, today: string): KoushuStats {
  const ls = data.lessons.filter((l) => l.koushuId === pack.id);
  const scheduled = ls.filter((l) => l.status === 'scheduled');
  const done = scheduled.filter((l) => l.date < today).length;
  const planned = scheduled.length - done;
  const pending = creditsFor(data, pack.studentId).filter(
    (c) => c.lesson.koushuId === pack.id && c.remaining > 0,
  ).length;
  // 振替未定のコマは「振替未定」で数えるので、「まだ入れていない」には含めない
  return { pack, done, planned, pending, unscheduled: Math.max(0, pack.count - scheduled.length - pending) };
}

// ---------------------------------------------------------------- 月ごとの回数

export interface MonthStats {
  quota: number; // 規定回数（ルールの合計）
  regular: number; // その月の分として数える通常コマ
  absent: number; // うち振替・振替未定
  extra: number; // 追加コマ（日付がその月）
  koushu: number; // 講習コマ（日付がその月）
}

export function monthStats(data: AppData, studentId: string, month: string): MonthStats {
  const quota = data.rules
    .filter((r) => r.studentId === studentId && monthOf(r.fromDate) <= month && (!r.untilDate || monthOf(r.untilDate) >= month))
    .reduce((s, r) => s + r.perMonth, 0);
  const mine = data.lessons.filter((l) => l.studentId === studentId);
  const regularLs = mine.filter((l) => l.kind === 'regular' && l.quotaMonth === month);
  return {
    quota,
    regular: regularLs.length,
    absent: regularLs.filter((l) => l.status === 'absent').length,
    extra: mine.filter((l) => l.kind === 'extra' && l.status === 'scheduled' && monthOf(l.date) === month).length,
    koushu: mine.filter((l) => l.kind === 'koushu' && l.status === 'scheduled' && monthOf(l.date) === month).length,
  };
}
