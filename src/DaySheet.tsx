import { useRef } from 'react';
import type { PointerEvent } from 'react';
import { SEASON_LABEL, type Lesson } from './types.ts';
import { useApp } from './context.ts';
import { addDays, duration, longDate, shortDate } from './date.ts';
import { holidayName, lessonMarks, tint, type Derived } from './display.ts';
import { autoNotes, koushuCount, regularCount, transferTargets } from './logic.ts';
import { useLongPress } from './useLongPress.ts';
import { useSwipeDown } from './useSwipeDown.ts';

interface Props {
  date: string;
  /** 振替済みのお休みをタップ: 詳細を閉じて、カレンダーに振替先までの矢印を出す */
  onShowTransfer: (lessonId: string) => void;
  derived: Derived;
  height: number;
  onClose: () => void;
  onChangeDate: (date: string) => void;
}

export function DaySheet({ date, derived, height, onClose, onChangeDate, onShowTransfer }: Props) {
  const { data, openLessonEditor, openTestEditor } = useApp();
  const lessons = derived.lessons
    .filter((l) => l.date === date)
    .sort((a, b) => a.start.localeCompare(b.start));
  const tests = data.tests.filter(
    (t) => t.startDate <= date && date <= t.endDate && !(t.studentId && derived.students.get(t.studentId)?.archived),
  );
  const holiday = holidayName(date);

  // 下スワイプで閉じる（どこを触っても OK）
  const { sheetRef, scrollRef: listRef, dragY, setDragY } = useSwipeDown(onClose);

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
          <SheetLesson key={l.id} lesson={l} derived={derived} onShowTransfer={onShowTransfer} />
        ))}
        <div className="hint center">タップで開く ／ 長押しでその生徒を強調</div>
      </div>
      <div className="sheet-nav">
        <button className="btn nav" onClick={() => onChangeDate(addDays(date, -1))}>‹</button>
        <button className="btn nav" onClick={() => onChangeDate(addDays(date, 1))}>›</button>
      </div>
    </div>
  );
}

function SheetLesson({ lesson: l, derived, onShowTransfer }: { lesson: Lesson; derived: Derived; onShowTransfer: (id: string) => void }) {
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
    <div className={`sheet-row ${absent ? (targets.length ? 'absent' : 'pending') : ''}`} style={{ background: isHi ? tint(color, 0.12) : undefined }}>
      <div
        className="row-main"
        {...lp.handlers}
        onClick={() => {
          if (lp.consume()) return;
          // 振替済みのお休みは編集するものがないので、振替先までの矢印を出す
          if (absent && targets.length) onShowTransfer(l.id);
          else openLessonEditor({ lesson: l });
        }}
      >
        <div className="time">{l.start}〜{l.end}</div>
        <span className="dot" style={{ background: color }} />
        <div className="body">
          <div className="name" style={{ color: conflict ? '#e0201b' : undefined, fontWeight: isHi ? 700 : undefined }}>
            {absent && targets.length === 0 && '❗'}
            {lessonMarks(l, derived)}
            {s?.name ?? '?'}
            <CountBadge lesson={l} />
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

/** 名前の横の「12月 3/4」（その月の何コマ目 / その月のコマ数）。講習は「冬期 1/9」（何コマ目 / 購入コマ数） */
export function CountBadge({ lesson }: { lesson: Lesson }) {
  const { data } = useApp();
  const k = koushuCount(data, lesson);
  const c = k ?? regularCount(data, lesson);
  if (!c) return null;
  return (
    <span className="count-badge">
      <span className="cb-month">{'pack' in c ? SEASON_LABEL[c.pack.season].slice(0, 2) : `${c.month}月`}</span>
      <span className="cb-index">{c.index}</span>
      <span className="cb-total">/{c.total}</span>
    </span>
  );
}
