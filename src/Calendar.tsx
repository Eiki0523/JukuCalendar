import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Lesson } from './types.ts';
import { useApp } from './context.ts';
import { addDays, addMonths, daysInMonth, fromKey, monthOf, weekStart } from './date.ts';
import { holidayName, lessonMarks, tint, type Derived } from './display.ts';
import { layoutWeekBands, transferTargets, type BandItem } from './logic.ts';
import { useLongPress } from './useLongPress.ts';

export const ROW_H = 104;
const MONTHS_BACK = 12;
const MONTHS_AHEAD = 24;
const DAYNUM_H = 20;
const LANE_H = 16;

export interface CalendarHandle {
  scrollToDate: (date: string, smooth?: boolean) => void;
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
  useImperativeHandle(ref, () => ({ scrollToDate }));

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
      <div className="cal-body" style={{ height: weeks.length * ROW_H + bottomSpace }}>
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
                    onJump={(l) => {
                      const t = transferTargets(data, l.id)[0];
                      if (t) jumpToDate(t.date);
                      else onSelect(date);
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
  onJump: (l: Lesson) => void;
}

function DayCell({ date, today, selected, bandSpace, lessons, derived, highlightId, onSelect, onLongPressStudent, onJump }: CellProps) {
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
          onJump={() => onJump(l)}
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
  onJump,
}: {
  lesson: Lesson;
  derived: Derived;
  highlightId: string | null;
  onLongPress: () => void;
  onJump: () => void;
}) {
  const s = derived.students.get(l.studentId);
  const color = s?.color ?? '#999';
  const conflict = derived.conflicts.has(l.id);
  const absent = l.status === 'absent';
  const isHi = highlightId === l.studentId;
  const dim = highlightId !== null && !isHi;
  const lp = useLongPress(onLongPress);

  return (
    <div
      {...lp.handlers}
      className={`cell-lesson ${absent ? 'absent' : ''} ${isHi ? 'hi' : ''}`}
      style={{
        color: conflict ? '#e0201b' : color,
        background: isHi ? tint(color, 0.18) : undefined,
        opacity: dim ? 0.28 : absent ? 0.38 : 1,
      }}
      onClick={(e) => {
        if (lp.consume()) {
          e.stopPropagation();
          return;
        }
        if (absent) {
          e.stopPropagation();
          onJump();
        }
      }}
    >
      <span className="marks">{lessonMarks(l, derived)}</span>
      {s?.name ?? '?'}
    </div>
  );
}
