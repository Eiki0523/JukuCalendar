import { creditDetail } from './display.ts';
import { useRef, useState } from 'react';
import { useApp } from './context.ts';
import { addMinutes, monthOf, shortDate, WEEKDAY_JA } from './date.ts';
import { creditsFor, koushuStats, monthStats, newId } from './logic.ts';
import { exportBackup, listSnapshots, readBackupFile } from './store.ts';
import { firstFreeColor } from './ColorGrid.tsx';
import { CloudSection } from './CloudSection.tsx';
import type { Cloud } from './cloud.ts';
import { SwipeRow } from './SwipeRow.tsx';
import type { AppData } from './types.ts';
import { DEFAULT_FONT_SCALE, FONT_SCALES, SEASON_ICON, SEASON_LABEL } from './types.ts';

export function StudentsTab() {
  const { data, update, today, openStudent } = useApp();
  const [showArchived, setShowArchived] = useState(false);
  const list = data.students.filter((s) => !!s.archived === showArchived);

  // 生徒の追加は、ブラウザの入力窓（prompt）ではなく画面の中の入力欄で
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const add = () => {
    const name = newName;
    if (!name.trim()) return;
    setAdding(false);
    setNewName('');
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
        {!showArchived && !adding && <button className="btn small primary" onClick={() => setAdding(true)}>＋生徒を追加</button>}
      </div>
      {adding && (
        <form
          className="add-student"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="生徒の名前" />
          <button type="button" className="btn small" onClick={() => (setAdding(false), setNewName(''))}>やめる</button>
          <button type="submit" className="btn small primary" disabled={!newName.trim()}>追加</button>
        </form>
      )}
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
      <div className="hint">振替未定のコマと、まだ入れていない講習のコマです。</div>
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
                {creditDetail(c) && <div className="muted small">{creditDetail(c)}</div>}
              </div>
              <button
                className="btn small"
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
                  {st.pack.count}コマ中 {st.unscheduled}コマ まだ入れていない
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

export function SettingsTab({ onReplaceData, cloud }: { onReplaceData: (d: AppData) => void; cloud: Cloud }) {
  const { data, update } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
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

      <CloudSection cloud={cloud} />

      <section>
        <h3>文字の大きさ</h3>
        <div className="seg">
          {FONT_SCALES.map((f) => (
            <button
              key={f.value}
              className={(data.settings.fontScale ?? DEFAULT_FONT_SCALE) === f.value ? 'on' : ''}
              onClick={() => update((d) => ({ ...d, settings: { ...d.settings, fontScale: f.value } }))}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>バックアップ</h3>
        <p className="muted small">
          {cloud.email
            ? '予定はクラウドにも保存されています。念のため、ときどきファイルにも書き出しておくと安心です。'
            : 'データはこの端末のブラウザの中だけに保存されています。ブラウザのデータを消したり端末を変えたりすると消えるので、ときどきファイルに書き出して、iCloud Drive やパソコンに置いておいてください。'}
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

    </div>
  );
}
