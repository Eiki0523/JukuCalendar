import { useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { useApp } from './context.ts';
import { addMinutes, monthOf, shortDate, WEEKDAY_JA } from './date.ts';
import { creditsFor, koushuStats, monthStats, newId } from './logic.ts';
import { exportBackup, listSnapshots, readBackupFile } from './store.ts';
import { firstFreeColor } from './ColorGrid.tsx';
import type { AppData } from './types.ts';
import { SEASON_ICON, SEASON_LABEL } from './types.ts';

export function StudentsTab() {
  const { data, update, today, openStudent } = useApp();
  const [showArchived, setShowArchived] = useState(false);
  const list = data.students.filter((s) => !!s.archived === showArchived);

  const add = () => {
    const name = prompt('生徒の名前');
    if (!name?.trim()) return;
    const color = firstFreeColor(data.students.filter((s) => !s.archived).map((s) => s.color));
    const id = newId();
    update((d) => ({
      ...d,
      students: [...d.students, { id, name: name.trim(), color, online: false, lessonMinutes: 60, memo: '' }],
    }));
    openStudent(id);
  };

  const setArchived = (id: string, archived: boolean) =>
    update((d) => ({
      ...d,
      students: d.students.map((s) =>
        s.id === id ? { ...s, archived: archived || undefined, archivedAt: archived ? today : undefined } : s,
      ),
    }));

  return (
    <div className="tab-page">
      <div className="tab-title">
        {showArchived ? '退塾した生徒' : '生徒'}
        <div className="spacer" />
        {!showArchived && <button className="btn small primary" onClick={add}>＋生徒を追加</button>}
      </div>
      {list.length === 0 && (
        <div className="empty">
          {showArchived ? '退塾した生徒はいません' : '「＋生徒を追加」から登録してください'}
        </div>
      )}
      {!showArchived && list.length > 0 && <div className="hint">左にスワイプすると「退塾」ボタンが出ます</div>}
      {list.map((s) => {
        const rules = data.rules.filter((r) => r.studentId === s.id);
        const st = monthStats(data, s.id, monthOf(today));
        const credits = creditsFor(data, s.id).filter((c) => c.remaining > 0).length;
        const content = (
          <>
            <span className="dot big" style={{ background: s.color }} />
            <div className="grow">
              <div style={{ color: s.color, fontWeight: 600 }}>
                {s.online ? '💻' : ''}
                {s.name}
              </div>
              <div className="muted small">
                {s.archived
                  ? `${s.archivedAt ? shortDate(s.archivedAt) + 'に' : ''}退塾`
                  : (rules.map((r) => `${WEEKDAY_JA[r.weekday]} ${r.start}〜${addMinutes(r.start, r.minutes)}`).join(' / ') || '毎週の通常授業なし') +
                    `　今月 ${st.regular}/${st.quota}` +
                    (credits > 0 ? `　振替待ち${credits}` : '')}
              </div>
            </div>
          </>
        );
        return showArchived ? (
          <div className="list-row" key={s.id}>
            {content}
            <button
              className="btn small primary"
              onClick={() => {
                if (confirm(`「${s.name}」を通塾中に戻しますか？\n授業もカレンダーにまた表示されます。`)) setArchived(s.id, false);
              }}
            >
              復元
            </button>
          </div>
        ) : (
          <SwipeRow
            key={s.id}
            onTap={() => openStudent(s.id)}
            actionLabel="退塾"
            onAction={() => {
              if (
                confirm(
                  `「${s.name}」を退塾にしますか？\n\n今日（${shortDate(today)}）以降の授業はカレンダーに表示されなくなります。\n記録は消えず、「退塾した生徒を表示」からいつでも復元できます。`,
                )
              ) {
                setArchived(s.id, true);
                return true;
              }
              return false;
            }}
          >
            {content}
            <span className="muted">›</span>
          </SwipeRow>
        );
      })}
      <button className="btn link" onClick={() => setShowArchived(!showArchived)}>
        {showArchived ? '‹ 通塾中の生徒に戻る' : '退塾した生徒を表示'}
      </button>
    </div>
  );
}

const ACTION_W = 88;

/** 左にスワイプするとボタンが出る行 */
function SwipeRow({
  children,
  onTap,
  actionLabel,
  onAction,
}: {
  children: ReactNode;
  onTap: () => void;
  actionLabel: string;
  /** true を返したら閉じる */
  onAction: () => boolean;
}) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const st = useRef<{ x0: number; y0: number; base: number; horizontal: boolean | null; moved: boolean } | null>(null);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    st.current = { x0: e.clientX, y0: e.clientY, base: x, horizontal: null, moved: false };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const s = st.current;
    if (!s) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (s.horizontal === null && Math.hypot(dx, dy) > 6) {
      s.horizontal = Math.abs(dx) > Math.abs(dy);
      if (s.horizontal) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 取れなくても動く */
        }
        setDragging(true);
      }
    }
    if (s.horizontal) {
      s.moved = true;
      setX(Math.max(-ACTION_W * 1.3, Math.min(0, s.base + dx)));
    }
  };
  const up = () => {
    const s = st.current;
    st.current = null;
    setDragging(false);
    if (!s) return;
    if (s.moved) {
      setX(x < -ACTION_W / 2 ? -ACTION_W : 0);
    } else if (x !== 0) {
      setX(0); // 開いているときのタップは閉じるだけ
    } else if (s.horizontal === null) {
      onTap();
    }
  };

  return (
    <div className="swipe-row">
      <button
        className="swipe-action"
        style={{ width: ACTION_W }}
        onClick={() => {
          if (onAction()) setX(0);
        }}
      >
        {actionLabel}
      </button>
      <div
        className="list-row clickable swipe-content"
        style={{ transform: `translateX(${x}px)`, transition: dragging ? 'none' : 'transform 0.2s' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          st.current = null;
          setDragging(false);
          setX(x < -ACTION_W / 2 ? -ACTION_W : 0);
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** 振替待ち（預かりコマ）と、日付が決まっていない講習コマの一覧 */
export function PendingTab() {
  const { data, today, openLessonEditor, openStudent } = useApp();
  const students = data.students.filter((s) => !s.archived);
  const rows = students
    .map((s) => ({
      s,
      credits: creditsFor(data, s.id).filter((c) => c.remaining > 0),
      packs: data.koushu
        .filter((k) => k.studentId === s.id)
        .map((k) => koushuStats(data, k, today))
        .filter((st) => st.unscheduled > 0),
    }))
    .filter((r) => r.credits.length > 0 || r.packs.length > 0);

  return (
    <div className="tab-page">
      <div className="tab-title">振替待ち</div>
      <div className="hint">振替未定の預かりコマと、まだ日付を入れていない講習コマです。</div>
      {rows.length === 0 && <div className="empty">振替待ちはありません 🎉</div>}
      {rows.map(({ s, credits, packs }) => (
        <section key={s.id} className="pending-block">
          <h3 style={{ color: s.color, borderColor: s.color }} onClick={() => openStudent(s.id)}>
            {s.online ? '💻' : ''}
            {s.name}
          </h3>
          {credits.map((c) => (
            <div className="list-row" key={c.lesson.id}>
              <div>
                {shortDate(c.lesson.date)}（{WEEKDAY_JA[new Date(c.lesson.date + 'T00:00').getDay()]}） {c.lesson.start}の分
                <div className="muted small">
                  残り{c.remaining}分{c.used > 0 ? `（${c.used}分使用済み）` : ''}
                  {c.lesson.kind === 'koushu' ? '・講習' : ''}
                </div>
              </div>
              <button
                className="btn small primary"
                onClick={() =>
                  openLessonEditor({
                    studentId: s.id,
                    kind: c.lesson.kind,
                    koushuId: c.lesson.koushuId,
                    transferUses: [{ fromLessonId: c.lesson.id, minutes: c.remaining }],
                  })
                }
              >
                振替先を入れる
              </button>
            </div>
          ))}
          {packs.map((st) => (
            <div className="list-row" key={st.pack.id}>
              <div>
                {SEASON_ICON[st.pack.season]} {st.pack.year} {SEASON_LABEL[st.pack.season]}
                <div className="muted small">
                  {st.pack.count}コマ中 あと{st.unscheduled}コマ 日付未定
                </div>
              </div>
              <button
                className="btn small primary"
                onClick={() => openLessonEditor({ studentId: s.id, kind: 'koushu', koushuId: st.pack.id })}
              >
                ＋コマを入れる
              </button>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

export function SettingsTab({ onReplaceData }: { onReplaceData: (d: AppData) => void }) {
  const { data, update } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [presetText, setPresetText] = useState(data.settings.timePresets.join(' '));
  const last = data.settings.lastExportAt ? new Date(data.settings.lastExportAt) : null;
  const snaps = listSnapshots();

  const restore = (d: AppData, label: string) => {
    if (
      confirm(
        `${label}の内容に置き換えます。\n今のデータ（生徒${data.students.length}人・コマ${data.lessons.length}件）は上書きされます。\n\n念のため、先に今のデータもバックアップしておくのがおすすめです。続けますか？`,
      )
    ) {
      onReplaceData(d);
      alert('復元しました');
    }
  };

  return (
    <div className="tab-page">
      <div className="tab-title">設定</div>

      <section>
        <h3>バックアップ</h3>
        <p className="muted small">
          データはこの端末のブラウザの中だけに保存されています。ブラウザのデータを消したり端末を変えたりすると消えるので、
          ときどきファイルに書き出して、iCloud Drive やパソコンに置いておいてください。
        </p>
        <div className="info">
          最後に書き出した日時: {last ? last.toLocaleString('ja-JP') : 'まだありません'}
        </div>
        <button className="btn block primary" onClick={() => update((d) => exportBackup(d))}>
          バックアップを書き出す（ファイルに保存）
        </button>
        <button className="btn block" onClick={() => fileRef.current?.click()}>
          バックアップから復元する
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              restore(await readBackupFile(f), `「${f.name}」`);
            } catch (err) {
              alert(`読み込めませんでした: ${(err as Error).message}`);
            }
          }}
        />
      </section>

      <section>
        <h3>自動の控え（この端末内・1日1回・7日分）</h3>
        <p className="muted small">操作を間違えたときに、その日の状態へ戻せます（端末ごと消えた場合は戻せません）。</p>
        {snaps.map((s) => (
          <div className="list-row" key={s.savedAt}>
            <div>
              {new Date(s.savedAt).toLocaleString('ja-JP')}
              <div className="muted small">生徒{s.data.students.length}人・コマ{s.data.lessons.length}件</div>
            </div>
            <button className="btn small" onClick={() => restore(s.data, new Date(s.savedAt).toLocaleString('ja-JP'))}>
              この時点に戻す
            </button>
          </div>
        ))}
      </section>

      <section>
        <h3>よく使う開始時刻</h3>
        <div className="row-wrap">
          <input value={presetText} onChange={(e) => setPresetText(e.target.value)} placeholder="17:00 18:15 19:30" />
          <button
            className="btn small primary"
            onClick={() => {
              const list = presetText
                .split(/[\s,、]+/)
                .map((x) => x.trim())
                .filter((x) => /^\d{1,2}:\d{2}$/.test(x))
                .map((x) => x.padStart(5, '0'));
              update((d) => ({ ...d, settings: { ...d.settings, timePresets: list } }));
              setPresetText(list.join(' '));
            }}
          >
            保存
          </button>
        </div>
        <p className="muted small">スペース区切りで入力。授業を入れるときにワンタップで選べます。</p>
      </section>
    </div>
  );
}
