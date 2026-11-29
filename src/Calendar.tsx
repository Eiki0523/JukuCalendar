import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Lesson } from './types.ts';
import { useApp } from './context.ts';
import { addDays, addMonths, daysInMonth, fromKey, monthOf, weekStart } from './date.ts';
import { holidayName, lessonMarks, tint, type Derived } from './display.ts';
import { layoutWeekBands, type BandItem } from './logic.ts';
import { useLongPress } from './useLongPress.ts';

export const ROW_H = 104;
const MONTHS_BACK = 12;
const MONTHS_AHEAD = 24;
const DAYNUM_H = 20;
const LANE_H = 16;

export interface CalendarHandle {
  scrollToDate: (date: string, smooth?: boolean) => void;
  /** 振替元のコマから振替先まで矢印を出す */
  showArrowFor: (lessonId: string) => void;
}

interface Props {
  derived: Derived;
  selected: string | null;
  onSelect: (date: string) => void;
  onVisibleMonth: (month: string) => void;
  bottomSpace: number;
}

interface Band extends BandItem {
  label: string;
  color: string;
  studentId?: string;
}

export const Calendar = forwardRef<CalendarHandle, Props>(function Calendar(
  { derived, selected, onSelect, onVisibleMonth, bottomSpace },
  ref,
) {
  const { data, today, highlightId, setHighlightId, jumpToDate } = useApp();
  const scroller = useRef<HTMLDivElement>(null);
  const [lastMonthReported, setLastMonthReported] = useState('');

  const weeks = useMemo(() => {
    const first = weekStart(`${addMonths(monthOf(today), -MONTHS_BACK)}-01`);
    const lastDays = daysInMonth(addMonths(monthOf(today), MONTHS_AHEAD));
    const last = weekStart(lastDays[lastDays.length - 1]);
    const out: string[] = [];
    for (let w = first; w <= last; w = addDays(w, 7)) out.push(w);
    return out;
  }, [today]);

  const rowIndex = useMemo(() => new Map(weeks.map((w, i) => [w, i])), [weeks]);

  const lessonsByDate = useMemo(() => {
    const m = new Map<string, Lesson[]>();
    for (const l of derived.lessons) {
      const arr = m.get(l.date) ?? [];
      arr.push(l);
      m.set(l.date, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.start.localeCompare(b.start));
    return m;
  }, [derived.lessons]);

  // 振替元（お休み）→ 振替先の最初のコマ
  const targetOf = useMemo(() => {
    const m = new Map<string, Lesson>();
    const sorted = [...derived.lessons].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    for (const l of sorted) for (const u of l.creditUses) if (!m.has(u.fromLessonId)) m.set(u.fromLessonId, l);
    return m;
  }, [derived.lessons]);

  // 振替元をタップしたときに出す、振替先までの山なりの矢印
  const [arrow, setArrow] = useState<{ d: string; head: string; color: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const showArrow = (from: HTMLElement, to: Lesson, color: string) => {
    const el = scroller.current;
    const toEl = body.current?.querySelector<HTMLElement>(`[data-lid="${to.id}"]`);
    if (!el || !body.current || !toEl) return jumpToDate(to.date);
    const b = body.current.getBoundingClientRect();
    const r1 = from.getBoundingClientRect();
    const r2 = toEl.getBoundingClientRect();
    const x1 = r1.left - b.left + Math.min(r1.width / 2, 24);
    const y1 = r1.top - b.top + 2;
    const x2 = r2.left - b.left + Math.min(r2.width / 2, 24);
    const y2 = r2.top - b.top + 2;
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const h = Math.max(30, Math.min(140, 24 + dist * 0.3));
    const cx = (x1 + x2) / 2;
    const cy = Math.min(y1, y2) - h;
    // 矢じり（終点での向き = 制御点 → 終点）
    const ang = Math.atan2(y2 - cy, x2 - cx);
    const a1 = ang + Math.PI - 0.45;
    const a2 = ang + Math.PI + 0.45;
    const head = `M ${x2 + 9 * Math.cos(a1)} ${y2 + 9 * Math.sin(a1)} L ${x2} ${y2} L ${x2 + 9 * Math.cos(a2)} ${y2 + 9 * Math.sin(a2)}`;
    setArrow({ d: `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`, head, color });
    // 両方が見えるようにスクロール
    const top = Math.min(y1, y2) - h / 2 - 24;
    const bottom = Math.max(y1, y2) + 24;
    const viewH = el.clientHeight - bottomSpace;
    if (top < el.scrollTop || bottom > el.scrollTop + viewH) {
      // 入りきらないときは、振替先が下の端に来るようにして、矢印をできるだけ見せる
      el.scrollTo({ top: Math.max(0, bottom - top <= viewH ? top : bottom - viewH), behavior: 'smooth' });
    }
  };

  // 祝日とテスト等を帯にする
  const bands = useMemo(() => {
    const out: Band[] = [];
    const startD = weeks[0];
    const endD = addDays(weeks[weeks.length - 1], 6);
    for (let d = startD; d <= endD; d = addDays(d, 1)) {
      const h = holidayName(d);
      if (h) out.push({ id: `h-${d}`, startDate: d, endDate: d, label: h, color: '#ef4b4b' });
    }
    for (const t of data.tests) {
      const s = t.studentId ? derived.students.get(t.studentId) : undefined;
      if (s?.archived) continue;
      out.push({
        id: t.id,
        startDate: t.startDate,
        endDate: t.endDate,
        label: s ? `${s.name} ${t.name}` : t.name,
        color: s?.color ?? '#7a7a80',
        studentId: t.studentId,
      });
    }
    return out;
  }, [weeks, data.tests, derived.students]);

  const weekBands = useMemo(() => weeks.map((w) => layoutWeekBands(w, bands)), [weeks, bands]);

  // 月の大きな数字の位置
  const monthMarks = useMemo(() => {
    const out: { month: string; top: number }[] = [];
    for (let i = -MONTHS_BACK; i <= MONTHS_AHEAD; i++) {
      const m = addMonths(monthOf(today), i);
      const days = daysInMonth(m);
      const r1 = rowIndex.get(weekStart(days[0]));
      const r2 = rowIndex.get(weekStart(days[days.length - 1]));
      if (r1 === undefined || r2 === undefined) continue;
      out.push({ month: m, top: ((r1 + r2 + 1) / 2) * ROW_H });
    }
    return out;
  }, [rowIndex, today]);

  const scrollToDate = (date: string, smooth = true) => {
    const idx = rowIndex.get(weekStart(date));
    if (idx === undefined || !scroller.current) return;
    scroller.current.scrollTo({ top: idx * ROW_H, behavior: smooth ? 'smooth' : 'auto' });
  };
  useImperativeHandle(ref, () => ({
    scrollToDate,
    showArrowFor: (lessonId: string) => {
      const from = body.current?.querySelector<HTMLElement>(`[data-lid="${lessonId}"]`);
      const to = targetOf.get(lessonId);
      const l = derived.lessons.find((x) => x.id === lessonId);
      if (from && to && l) showArrow(from, to, derived.students.get(l.studentId)?.color ?? '#555');
    },
  }));

  useLayoutEffect(() => {
    const idx = rowIndex.get(weekStart(today)) ?? 0;
    if (scroller.current) scroller.current.scrollTop = Math.max(0, idx - 1) * ROW_H;
    handleScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleScroll() {
    const el = scroller.current;
    if (!el) return;
    const row = Math.min(weeks.length - 1, Math.floor((el.scrollTop + ROW_H * 0.6) / ROW_H));
    const m = monthOf(addDays(weeks[row], 6));
    if (m !== lastMonthReported) {
      setLastMonthReported(m);
      onVisibleMonth(m);
    }
  }

  const toggleHighlight = (studentId: string) => setHighlightId(highlightId === studentId ? null : studentId);

  return (
    <div className="cal-scroller" ref={scroller} onScroll={handleScroll}>
      <div className="cal-body" ref={body} style={{ height: weeks.length * ROW_H + bottomSpace }} onClickCapture={() => arrow && setArrow(null)}>
        {weeks.map((w, i) => {
          const { segments } = weekBands[i];
          // 日ごとに、その日にかかっている帯の段数だけ空ける（帯の無い日まで下げない）
          const dayLanes = Array<number>(7).fill(0);
          for (const seg of segments)
            for (let c = seg.col; c < seg.col + seg.span; c++) dayLanes[c] = Math.max(dayLanes[c], seg.lane + 1);
          // 帯をタップしたら、その位置の日付を選ぶ
          const pickDate = (e: MouseEvent<HTMLDivElement>) => {
            const rect = e.currentTarget.parentElement!.getBoundingClientRect();
            const col = Math.max(0, Math.min(6, Math.floor(((e.clientX - rect.left) / rect.width) * 7)));
            onSelect(addDays(w, col));
          };
          return (
            <div className="cal-row" key={w} style={{ top: i * ROW_H, height: ROW_H }}>
              {Array.from({ length: 7 }, (_, d) => {
                const date = addDays(w, d);
                return (
                  <DayCell
                    key={date}
                    date={date}
                    today={today}
                    selected={selected === date}
                    bandSpace={dayLanes[d] * LANE_H}
                    lessons={lessonsByDate.get(date) ?? []}
                    derived={derived}
                    highlightId={highlightId}
                    onSelect={onSelect}
                    onLongPressStudent={toggleHighlight}
                    targetOf={targetOf}
                    onShowArrow={(el, l) => {
                      const t = targetOf.get(l.id);
                      if (t) showArrow(el, t, derived.students.get(l.studentId)?.color ?? '#555');
                    }}
                  />
                );
              })}
              {segments.map((seg) => {
                const dim = highlightId && seg.item.studentId !== highlightId && !seg.item.id.startsWith('h-');
                return (
                  <div
                    key={seg.item.id}
                    className={`band ${seg.isStart ? 'start' : ''} ${seg.isEnd ? 'end' : ''}`}
                    style={{
                      left: `calc(${(seg.col / 7) * 100}% + 2px)`,
                      width: `calc(${(seg.span / 7) * 100}% - 4px)`,
                      top: DAYNUM_H + seg.lane * LANE_H,
                      background: seg.item.color,
                      opacity: dim ? 0.3 : 1,
                    }}
                    onClick={pickDate}
                  >
                    {seg.item.label}
                  </div>
                );
              })}
            </div>
          );
        })}
        {arrow && (
          <svg className="transfer-arrow" width="100%" height="100%">
            <path className="line" d={arrow.d} stroke={arrow.color} pathLength={1} />
            <path d={arrow.head} stroke={arrow.color} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {monthMarks.map((m) => (
          <div className="month-mark" key={m.month} style={{ top: m.top }}>
            {Number(m.month.slice(5))}
          </div>
        ))}
      </div>
    </div>
  );
});

interface CellProps {
  date: string;
  today: string;
  selected: boolean;
  bandSpace: number;
  lessons: Lesson[];
  derived: Derived;
  highlightId: string | null;
  onSelect: (date: string) => void;
  onLongPressStudent: (id: string) => void;
  targetOf: Map<string, Lesson>;
  onShowArrow: (el: HTMLElement, l: Lesson) => void;
}

function DayCell({ date, today, selected, bandSpace, lessons, derived, highlightId, onSelect, onLongPressStudent, targetOf, onShowArrow }: CellProps) {
  const d = fromKey(date);
  const wd = d.getDay();
  const holiday = holidayName(date);
  const monthIdx = d.getFullYear() * 12 + d.getMonth();
  const numClass = ['day-num', holiday || wd === 0 ? 'red' : wd === 6 ? 'blue' : '', date === today ? 'today' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={`cal-cell ${monthIdx % 2 ? 'shade' : ''} ${date === today ? 'is-today' : ''} ${selected ? 'selected' : ''}`}
      onClick={() => onSelect(date)}
    >
      <div className={numClass}>{d.getDate()}</div>
      {bandSpace > 0 && <div style={{ height: bandSpace }} />}
      {lessons.map((l) => (
        <CellLesson
          key={l.id}
          lesson={l}
          derived={derived}
          highlightId={highlightId}
          onLongPress={() => onLongPressStudent(l.studentId)}
          hasTarget={targetOf.has(l.id)}
          onShowArrow={(el) => onShowArrow(el, l)}
        />
      ))}
    </div>
  );
}

function CellLesson({
  lesson: l,
  derived,
  highlightId,
  onLongPress,
  hasTarget,
  onShowArrow,
}: {
  lesson: Lesson;
  derived: Derived;
  highlightId: string | null;
  onLongPress: () => void;
  hasTarget: boolean;
  onShowArrow: (el: HTMLElement) => void;
}) {
  const s = derived.students.get(l.studentId);
  const color = s?.color ?? '#999';
  const conflict = derived.conflicts.has(l.id);
  const absent = l.status === 'absent';
  // 振替先が決まったお休みは薄く・取り消し線。振替未定は ❗＋赤字（薄くしない）
  const moved = absent && hasTarget;
  const pending = absent && !hasTarget;
  const isHi = highlightId === l.studentId;
  const dim = highlightId !== null && !isHi;
  const lp = useLongPress(onLongPress);

  return (
    <div
      {...lp.handlers}
      data-lid={l.id}
      className={`cell-lesson ${moved ? 'absent' : ''} ${isHi ? 'hi' : ''}`}
      style={{
        color: conflict || pending ? '#e0201b' : color,
        background: isHi ? tint(color, 0.18) : undefined,
        opacity: dim ? 0.28 : moved ? 0.38 : 1,
      }}
      onClick={(e) => {
        if (lp.consume()) {
          e.stopPropagation();
          return;
        }
        if (moved) {
          e.stopPropagation();
          onShowArrow(e.currentTarget);
        }
      }}
    >
      <span className="marks">{pending ? '❗' : ''}{lessonMarks(l, derived)}</span>
      {s?.name ?? '?'}
    </div>
  );
}
