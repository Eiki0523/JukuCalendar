import { useEffect, useMemo, useRef, useState } from 'react';
import { AppCtx, type Ctx, type LessonEditorInit, type TestEditorInit } from './context.ts';
import { useAppData } from './store.ts';
import { DEFAULT_FONT_SCALE } from './types.ts';
import { todayKey, WEEKDAY_JA } from './date.ts';
import { conflictIds, creditsFor, koushuIndexMap, visibleLessons } from './logic.ts';
import type { Derived } from './display.ts';
import { Calendar, type CalendarHandle } from './Calendar.tsx';
import { DaySheet } from './DaySheet.tsx';
import { LessonEditor } from './LessonEditor.tsx';
import { TestEditor } from './TestEditor.tsx';
import { StudentPage } from './StudentPage.tsx';
import { PendingTab, SettingsTab, StudentsTab } from './Tabs.tsx';

type Tab = 'calendar' | 'students' | 'pending' | 'settings';

/**
 * 開いている画面の状態。iPhone は別のアプリに切り替えている間にページを捨てることがあるので、
 * 戻ってきたときに同じ画面を開き直せるよう sessionStorage に残す（入力途中の内容までは戻らない）。
 */
interface UiState {
  tab: Tab;
  selected: string | null;
  sheetOpen: boolean;
  studentPage: string | null;
  lessonEditor: LessonEditorInit | null;
  testEditor: TestEditorInit | null;
}
const UI_KEY = 'jukucalendar:ui';
function loadUi(): Partial<UiState> {
  try {
    return JSON.parse(sessionStorage.getItem(UI_KEY) ?? '{}') as Partial<UiState>;
  } catch {
    return {};
  }
}

export default function App() {
  const { data, update, saveError, cloud } = useAppData();
  const [today, setToday] = useState(todayKey());
  const [ui0] = useState(loadUi);
  const [tab, setTab] = useState<Tab>(ui0.tab ?? 'calendar');
  const [visibleMonth, setVisibleMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(ui0.selected ?? null);
  const [sheetOpen, setSheetOpen] = useState(ui0.sheetOpen ?? false);
  const [studentPage, setStudentPage] = useState<string | null>(ui0.studentPage ?? null);
  const [lessonEditor, setLessonEditor] = useState<LessonEditorInit | null>(ui0.lessonEditor ?? null);
  const [testEditor, setTestEditor] = useState<TestEditorInit | null>(ui0.testEditor ?? null);

  // 文字の大きさ（設定タブ）。styles.css の font-size はすべて --fs 倍
  const fontScale = data.settings.fontScale ?? DEFAULT_FONT_SCALE;
  useEffect(() => {
    document.documentElement.style.setProperty('--fs', String(fontScale));
  }, [fontScale]);

  useEffect(() => {
    const ui: UiState = { tab, selected, sheetOpen, studentPage, lessonEditor, testEditor };
    try {
      sessionStorage.setItem(UI_KEY, JSON.stringify(ui));
    } catch {
      /* 残せなくても困らない */
    }
  }, [tab, selected, sheetOpen, studentPage, lessonEditor, testEditor]);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [viewportH, setViewportH] = useState(window.innerHeight);
  const calRef = useRef<CalendarHandle>(null);
  const pendingScroll = useRef<string | null>(null);

  // 日付が変わったら「今日」を更新
  useEffect(() => {
    const t = setInterval(() => setToday(todayKey()), 60_000);
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const derived: Derived = useMemo(() => {
    const lessons = visibleLessons(data);
    return {
      lessons,
      students: new Map(data.students.map((s) => [s.id, s])),
      packs: new Map(data.koushu.map((k) => [k.id, k])),
      conflicts: conflictIds(lessons),
      koushuIndex: koushuIndexMap(data.lessons),
    };
  }, [data]);

  const pendingCount = useMemo(
    () =>
      data.students
        .filter((s) => !s.archived)
        .reduce((n, s) => n + creditsFor(data, s.id).filter((c) => c.remaining > 0).length, 0),
    [data],
  );

  // 編集画面は開くたびに作り直す（振替ボタンで別の編集画面に切り替えたときに入力が混ざらないように）
  const [editorKey, setEditorKey] = useState(0);
  const openLessonEditor = (init: LessonEditorInit) => {
    setEditorKey((k) => k + 1);
    setLessonEditor(init);
  };

  const selectDate = (date: string) => {
    if (date === selected && sheetOpen) {
      setSheetOpen(false);
      return;
    }
    setSelected(date);
    setSheetOpen(true);
    calRef.current?.scrollToDate(date);
  };

  const jumpToDate = (date: string) => {
    setStudentPage(null);
    setLessonEditor(null);
    setTestEditor(null);
    setSelected(date);
    setSheetOpen(true);
    if (tab === 'calendar') calRef.current?.scrollToDate(date);
    else {
      pendingScroll.current = date;
      setTab('calendar');
    }
  };

  useEffect(() => {
    if (tab !== 'calendar') return;
    // 隠している間にスクロール位置が消えるブラウザもあるので、開いていた日へ戻す
    const target = pendingScroll.current ?? (sheetOpen ? selected : null);
    if (target) calRef.current?.scrollToDate(target, false);
    pendingScroll.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const ctx: Ctx = {
    data,
    update,
    today,
    openStudent: (id: string) => {
      setLessonEditor(null);
      setStudentPage(id);
    },
    openLessonEditor,
    openTestEditor: setTestEditor,
    jumpToDate,
    highlightId,
    setHighlightId,
  };

  const needsBackup =
    data.students.length > 0 &&
    (!data.settings.lastExportAt || Date.now() - new Date(data.settings.lastExportAt).getTime() > 7 * 86400_000);
  const highlighted = highlightId ? derived.students.get(highlightId) : undefined;
  const sheetH = Math.round(viewportH * 0.5);

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        {/* カレンダーは消さずに隠すだけ（ほかのタブから戻っても、開いていた詳細をそのままにする） */}
        <div className={`cal-page ${tab === 'calendar' ? '' : 'hidden'}`}>
          <>
            <header className="cal-head">
              <div>
                <div className="head-year">{visibleMonth.slice(0, 4)}</div>
                <div className="head-month">{Number(visibleMonth.slice(5))}月</div>
              </div>
              <div className="spacer" />
              {highlighted && (
                <button
                  className="hi-chip"
                  style={{ borderColor: highlighted.color, color: highlighted.color }}
                  onClick={() => setHighlightId(null)}
                >
                  {highlighted.name} を強調中 ✕
                </button>
              )}
            </header>
            <div className="weekdays">
              {WEEKDAY_JA.map((w, i) => (
                <div key={w} className={i === 0 ? 'red' : i === 6 ? 'blue' : ''}>{w}</div>
              ))}
            </div>
            <main className="cal-main">
              <Calendar
                ref={calRef}
                derived={derived}
                selected={sheetOpen ? selected : null}
                onSelect={selectDate}
                onVisibleMonth={setVisibleMonth}
                bottomSpace={sheetOpen ? sheetH : 0}
              />
              <button
                className="today-btn"
                style={{ bottom: sheetOpen ? sheetH + 12 : 12 }}
                onClick={() => calRef.current?.scrollToDate(today)}
                aria-label="今日へ"
              >
                今日
              </button>
              {sheetOpen && selected && (
                <DaySheet
                  date={selected}
                  derived={derived}
                  height={sheetH}
                  onClose={() => setSheetOpen(false)}
                  onShowTransfer={(id) => {
                    setSheetOpen(false);
                    // 詳細が閉じて画面の高さが戻ってから矢印を出す
                    setTimeout(() => calRef.current?.showArrowFor(id), 60);
                  }}
                  onChangeDate={(d) => {
                    setSelected(d);
                    calRef.current?.scrollToDate(d);
                  }}
                />
              )}
            </main>
          </>
        </div>
        {tab === 'students' && (
          <main className="tab-main">
            <StudentsTab />
          </main>
        )}
        {tab === 'pending' && (
          <main className="tab-main">
            <PendingTab />
          </main>
        )}
        {tab === 'settings' && (
          <main className="tab-main">
            <SettingsTab cloud={cloud} onReplaceData={(d) => update(() => d)} />
          </main>
        )}

        {saveError && <div className="save-error">保存できませんでした: {saveError}</div>}

        <nav className="tabbar">
          <button className={tab === 'calendar' ? 'on' : ''} onClick={() => setTab('calendar')}>
            <span className="ico">📅</span>カレンダー
          </button>
          <button className={tab === 'students' ? 'on' : ''} onClick={() => setTab('students')}>
            <span className="ico">👥</span>生徒
          </button>
          <button
            className="fab"
            aria-label="授業を追加"
            onClick={() => {
              if (data.students.length === 0) {
                alert('まず生徒を登録してください');
                setTab('students');
                return;
              }
              openLessonEditor({ date: (sheetOpen && selected) || today });
            }}
          >
            ＋
          </button>
          <button className={tab === 'pending' ? 'on' : ''} onClick={() => setTab('pending')}>
            <span className="ico">🔁{pendingCount > 0 && <span className="badge count">{pendingCount}</span>}</span>振替待ち
          </button>
          <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>
            <span className="ico">⚙️{(needsBackup || cloud.status === 'error') && <span className="badge">!</span>}</span>設定
          </button>
        </nav>

        {studentPage && <StudentPage studentId={studentPage} onClose={() => setStudentPage(null)} />}
        {lessonEditor && <LessonEditor key={editorKey} init={lessonEditor} onClose={() => setLessonEditor(null)} />}
        {testEditor && <TestEditor init={testEditor} onClose={() => setTestEditor(null)} />}
      </div>
    </AppCtx.Provider>
  );
}
