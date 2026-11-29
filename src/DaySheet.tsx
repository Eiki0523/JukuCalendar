import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Lesson } from './types.ts';
import { useApp } from './context.ts';
import { addDays, duration, longDate, shortDate } from './date.ts';
import { holidayName, lessonMarks, tint, type Derived } from './display.ts';
import { autoNotes, transferTargets } from './logic.ts';
import { useLongPress } from './useLongPress.ts';

interface Props {
  date: string;
  derived: Derived;
  height: number;
  onClose: () => void;
  onChangeDate: (date: string) => void;
}

export function DaySheet({ date, derived, height, onClose, onChangeDate }: Props) {
  const { data, openLessonEditor, openTestEditor } = useApp();
  const lessons = derived.lessons
    .filter((l) => l.date === date)
    .sort((a, b) => a.start.localeCompare(b.start));
  const tests = data.tests.filter(
    (t) => t.startDate <= date && date <= t.endDate && !(t.studentId && derived.students.get(t.studentId)?.archived),
  );
  const holiday = holidayName(date);

  // 下スワイプで閉じる。どこを触っても OK（一覧がスクロール途中なら、まず上までスクロールしてから）
  const [dragY, setDragY] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    let lastY = 0;
    let base: number | null = null; // 引っぱり始めた位置
    let dy = 0;
    const start = (e: TouchEvent) => {
      lastY = e.touches[0].clientY;
      base = null;
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      const y = e.touches[0].clientY;
      const list = listRef.current;
      const inList = list?.contains(e.target as Node);
      if (base === null && y > lastY && (!inList || list!.scrollTop <= 0)) base = lastY;
      lastY = y;
      if (base === null) return;
      e.preventDefault(); // 一覧のスクロールやページのバウンドを止める
      dy = Math.max(0, y - base);
      setDragY(dy);
    };
    const end = () => {
      if (base === null) return;
      base = null;
      if (dy > 70) closeRef.current();
      dy = 0;
      setDragY(0);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  // パソコンのマウスは、上のつまみ部分をドラッグ
  const drag = useRef<number | null>(null);
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return;
    drag.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== null) setDragY(Math.max(0, e.clientY - drag.current));
  };
  const onUp = () => {
    if (drag.current === null) return;
    drag.current = null;
    if (dragY > 70) onClose();
    setDragY(0);
  };

  return (
    <div
      className="day-sheet"
      ref={sheetRef}
      style={{ height, transform: dragY ? `translateY(${dragY}px)` : undefined, transition: dragY ? 'none' : undefined }}
    >
      <div className="sheet-grip" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div className="sheet-date">{longDate(date)}</div>
          {holiday && <span className="pill red">{holiday}</span>}
          <div className="spacer" />
          <button className="btn small" onClick={() => openTestEditor({ date })}>＋テスト等</button>
          <button className="btn small primary" onClick={() => openLessonEditor({ date })}>＋授業</button>
        </div>
      </div>
      <div className="sheet-list" ref={listRef}>
        {tests.map((t) => {
          const s = t.studentId ? derived.students.get(t.studentId) : undefined;
          return (
            <div className="sheet-row" key={t.id} onClick={() => openTestEditor({ test: t })}>
              <div className="row-main">
                <div className="time">
                  {t.startDate === t.endDate ? '終日' : `${shortDate(t.startDate)}〜${shortDate(t.endDate)}`}
                </div>
                <span className="dot" style={{ background: s?.color ?? '#888' }} />
                <div className="body">
                  <div className="name">{s ? `${s.name}　` : ''}{t.name}</div>
                  {t.memo && <div className="note">{t.memo}</div>}
                </div>
              </div>
            </div>
          );
        })}
        {lessons.length === 0 && tests.length === 0 && <div className="empty">予定はありません</div>}
        {lessons.map((l) => (
          <SheetLesson key={l.id} lesson={l} derived={derived} />
        ))}
        <div className="hint center">タップで編集・振替 ／ 長押しでその生徒を強調</div>
      </div>
      <div className="sheet-nav">
        <button className="btn nav" onClick={() => onChangeDate(addDays(date, -1))}>‹</button>
        <button className="btn nav" onClick={() => onChangeDate(addDays(date, 1))}>›</button>
      </div>
    </div>
  );
}

function SheetLesson({ lesson: l, derived }: { lesson: Lesson; derived: Derived }) {
  const { data, openLessonEditor, highlightId, setHighlightId } = useApp();
  const s = derived.students.get(l.studentId);
  const color = s?.color ?? '#999';
  const absent = l.status === 'absent';
  const conflict = derived.conflicts.has(l.id);
  const isHi = highlightId === l.studentId;
  const lp = useLongPress(() => setHighlightId(isHi ? null : l.studentId));
  const targets = absent ? transferTargets(data, l.id) : [];
  const notes = autoNotes(data, l);

  return (
    <div className={`sheet-row ${absent ? 'absent' : ''}`} style={{ background: isHi ? tint(color, 0.12) : undefined }}>
      <div
        className="row-main"
        {...lp.handlers}
        onClick={() => {
          if (lp.consume()) return;
          openLessonEditor({ lesson: l });
        }}
      >
        <div className="time">{l.start}〜{l.end}</div>
        <span className="dot" style={{ background: color }} />
        <div className="body">
          <div className="name" style={{ color: conflict ? '#e0201b' : undefined, fontWeight: isHi ? 700 : undefined }}>
            {lessonMarks(l, derived)}
            {s?.name ?? '?'}
            <span className="dur">{duration(l.start, l.end)}分</span>
          </div>
          {absent && (
            <div className="note status">
              {targets.length > 0 ? `振替済み → ${targets.map((t) => shortDate(t.date)).join('・')}` : '振替未定'}
            </div>
          )}
          {conflict && <div className="note warn">時間が他の授業と被っています</div>}
          {notes.map((n) => (
            <div className="note" key={n}>{n}</div>
          ))}
          {l.note && <div className="note">{l.note}</div>}
        </div>
      </div>
    </div>
  );
}
