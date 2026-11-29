import { useState } from 'react';
import type { KoushuPack, Season, Student, WeeklyRule } from './types.ts';
import { SEASON_ICON, SEASON_LABEL } from './types.ts';
import { useApp } from './context.ts';
import { ColorGrid } from './ColorGrid.tsx';
import { NumField } from './NumField.tsx';
import { addMinutes, addMonths, monthOf, shortDate, WEEKDAY_JA } from './date.ts';
import { applyRuleChange, creditsFor, koushuStats, monthStats, newId, removeRule } from './logic.ts';
import { horizonMonth } from './store.ts';

export function StudentPage({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const { data, update, today, openLessonEditor, openTestEditor, jumpToDate } = useApp();
  const s = data.students.find((x) => x.id === studentId);
  const [editingRule, setEditingRule] = useState<WeeklyRule | null>(null);
  const [addingPack, setAddingPack] = useState(false);
  const [pickingColor, setPickingColor] = useState(false);

  if (!s) return null;

  const patch = (p: Partial<Student>) =>
    update((d) => ({ ...d, students: d.students.map((x) => (x.id === s.id ? { ...x, ...p } : x)) }));

  const rules = data.rules.filter((r) => r.studentId === s.id);
  const credits = creditsFor(data, s.id).filter((c) => c.remaining > 0);
  const packs = data.koushu.filter((k) => k.studentId === s.id).sort((a, b) => b.year - a.year);
  const tests = data.tests.filter((t) => t.studentId === s.id && t.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const upcoming = data.lessons
    .filter((l) => l.studentId === s.id && l.date >= today)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .slice(0, 12);
  const thisMonth = monthOf(today);
  const months = [thisMonth, addMonths(thisMonth, 1)];

  return (
    <div className="page">
      <div className="page-head" style={{ borderColor: s.color }}>
        <button className="btn link" onClick={onClose}>‹ 戻る</button>
        <div className="page-title" style={{ color: s.color }}>{s.online ? '💻' : ''}{s.name}</div>
        <div style={{ width: 60 }} />
      </div>
      <div className="page-body">
        <section>
          <h3>基本情報</h3>
          <div className="field">
            <span>名前・色</span>
            <div className="row-wrap nowrap">
              <input className="grow-input" value={s.name} onChange={(e) => patch({ name: e.target.value })} />
              <button
                className="swatch big on"
                style={{ background: s.color }}
                onClick={() => setPickingColor(!pickingColor)}
                aria-label="色を変える"
              />
            </div>
            {pickingColor && (
              <ColorGrid
                value={s.color}
                excludeStudentId={s.id}
                onPick={(c) => {
                  patch({ color: c });
                  setPickingColor(false);
                }}
              />
            )}
          </div>
          <div className="field">
            <span>授業の形・1コマの時間</span>
            <div className="row-wrap nowrap">
              <button className={`btn toggle ${s.online ? 'online' : ''}`} onClick={() => patch({ online: !s.online })}>
                {s.online ? '💻 オンライン' : '🏫 対面'}
              </button>
              <NumField value={s.lessonMinutes} min={5} max={600} step={5} fallback={60} onChange={(n) => patch({ lessonMinutes: n })} />
              <span className="muted">分</span>
            </div>
            <div className="hint">ボタンを押すと 対面 ⇔ オンライン が切り替わります</div>
          </div>
          <label className="field">
            <span>メモ</span>
            <textarea rows={2} value={s.memo} onChange={(e) => patch({ memo: e.target.value })} placeholder="学年、学校、連絡先など" />
          </label>
        </section>

        <section>
          <h3>今月・来月のコマ数</h3>
          <div className="hint" style={{ marginTop: 0, marginBottom: 4 }}>
            通常は「入っているコマ／月の規定回数」。振替した分もその月に数えます。
          </div>
          <table className="stats">
            <thead>
              <tr><th></th><th>通常</th><th>➕追加</th><th>講習</th></tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const st = monthStats(data, s.id, m);
                return (
                  <tr key={m}>
                    <th>{Number(m.slice(5))}月</th>
                    <td>
                      {st.regular}/{st.quota}
                      {st.absent > 0 && <span className="muted">（振替{st.absent}）</span>}
                    </td>
                    <td>{st.extra}</td>
                    <td>{st.koushu}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section>
          <h3>毎週の通常授業</h3>
          {rules.length === 0 && <div className="muted">まだありません</div>}
          {rules.map((r) => (
            <div className="list-row" key={r.id}>
              <div>
                毎週{WEEKDAY_JA[r.weekday]}曜 {r.start}〜{addMinutes(r.start, r.minutes)}　月{r.perMonth}回
                <div className="muted small">
                  {shortDate(r.fromDate)}から{r.untilDate ? `${shortDate(r.untilDate)}まで` : ''}
                </div>
              </div>
              <button className="btn small" onClick={() => setEditingRule(r)}>編集</button>
            </div>
          ))}
          <button
            className="btn block"
            onClick={() =>
              setEditingRule({
                id: newId(),
                studentId: s.id,
                weekday: 1,
                start: data.settings.timePresets[0] ?? '17:00',
                minutes: s.lessonMinutes,
                perMonth: 4,
                fromDate: today,
                skipDates: [],
              })
            }
          >
            ＋毎週の通常授業を追加
          </button>
          {editingRule && (
            <RuleForm
              rule={editingRule}
              isNew={!rules.some((r) => r.id === editingRule.id)}
              onCancel={() => setEditingRule(null)}
              onSave={(r) => {
                // 新しいルールは開始日から作る（過去の分も）。変更は今日以降だけ作り直す
                update((d) =>
                  d.rules.some((x) => x.id === r.id)
                    ? applyRuleChange(d, r, today, horizonMonth())
                    : { ...d, rules: [...d.rules, r] },
                );
                setEditingRule(null);
              }}
              onDelete={() => {
                if (confirm('この毎週の通常授業を削除しますか？（今日以降の、手を加えていないコマも消えます）')) {
                  update((d) => removeRule(d, editingRule.id, today));
                  setEditingRule(null);
                }
              }}
            />
          )}
        </section>

        <section>
          <h3>預かりコマ（振替未定）</h3>
          {credits.length === 0 && <div className="muted">ありません</div>}
          {credits.map((c) => (
            <div className="list-row" key={c.lesson.id}>
              <div>
                {shortDate(c.lesson.date)} {c.lesson.start}の分
                <div className="muted small">残り{c.remaining}分{c.used > 0 ? `（${c.used}分使用済み）` : ''}</div>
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
        </section>

        <section>
          <h3>講習</h3>
          {packs.map((p) => (
            <PackRow key={p.id} pack={p} />
          ))}
          {addingPack ? (
            <PackForm
              onCancel={() => setAddingPack(false)}
              onSave={(p) => {
                update((d) => ({ ...d, koushu: [...d.koushu, { ...p, studentId: s.id }] }));
                setAddingPack(false);
              }}
            />
          ) : (
            <button className="btn block" onClick={() => setAddingPack(true)}>＋講習を登録（何コマ買ったか）</button>
          )}
        </section>

        <section>
          <h3>テスト等</h3>
          {tests.length === 0 && <div className="muted">予定はありません</div>}
          {tests.map((t) => (
            <div className="list-row" key={t.id} onClick={() => openTestEditor({ test: t })}>
              <div>
                {t.name}
                <div className="muted small">
                  {t.startDate === t.endDate ? shortDate(t.startDate) : `${shortDate(t.startDate)}〜${shortDate(t.endDate)}`}
                  {t.memo ? `　${t.memo}` : ''}
                </div>
              </div>
            </div>
          ))}
          <button className="btn block" onClick={() => openTestEditor({ studentId: s.id })}>＋テスト等を追加</button>
        </section>

        <section>
          <h3>これからの予定</h3>
          {upcoming.length === 0 && <div className="muted">ありません</div>}
          {upcoming.map((l) => (
            <div className={`list-row clickable ${l.status === 'absent' ? 'faded' : ''}`} key={l.id} onClick={() => jumpToDate(l.date)}>
              <div>
                {shortDate(l.date)}（{WEEKDAY_JA[new Date(l.date + 'T00:00').getDay()]}） {l.start}〜{l.end}
                {l.kind === 'extra' && ' ➕'}
                {l.kind === 'koushu' && ' 講習'}
                {l.status === 'absent' && ' （振替）'}
              </div>
              <span className="muted">›</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function RuleForm({
  rule,
  isNew,
  onSave,
  onCancel,
  onDelete,
}: {
  rule: WeeklyRule;
  isNew: boolean;
  onSave: (r: WeeklyRule) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const { data } = useApp();
  const [r, setR] = useState(rule);
  const set = (p: Partial<WeeklyRule>) => setR({ ...r, ...p });

  return (
    <div className="subform">
      <div className="field">
        <span>曜日</span>
        <div className="seg">
          {WEEKDAY_JA.map((w, i) => (
            <button key={w} className={r.weekday === i ? 'on' : ''} onClick={() => set({ weekday: i })}>{w}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>開始</span>
        <div className="row-wrap">
          <input type="time" value={r.start} step={300} onChange={(e) => e.target.value && set({ start: e.target.value })} />
          {data.settings.timePresets.map((p) => (
            <button key={p} className={`chip ${r.start === p ? 'on' : ''}`} onClick={() => set({ start: p })}>{p}</button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>時間</span>
        <div className="row-wrap">
          <NumField value={r.minutes} min={5} max={600} step={5} onChange={(n) => set({ minutes: n })} />
          <span className="muted">分（{r.start}〜{addMinutes(r.start, r.minutes)}）</span>
        </div>
      </label>
      <label className="field">
        <span>月の回数</span>
        <div className="row-wrap">
          <NumField value={r.perMonth} min={1} max={5} onChange={(n) => set({ perMonth: n })} />
          <span className="muted">回（5週ある月は最後の週に入れません）</span>
        </div>
      </label>
      <label className="field">
        <span>開始日</span>
        <input type="date" value={r.fromDate} onChange={(e) => e.target.value && set({ fromDate: e.target.value })} />
      </label>
      <label className="field">
        <span>終了日</span>
        <input type="date" value={r.untilDate ?? ''} onChange={(e) => set({ untilDate: e.target.value || undefined })} />
      </label>
      {!isNew && <div className="hint">保存すると、今日以降の「手を加えていないコマ」が新しい設定で作り直されます。</div>}
      <div className="row-wrap end">
        {!isNew && <button className="btn small danger" onClick={onDelete}>削除</button>}
        <div className="spacer" />
        <button className="btn small" onClick={onCancel}>キャンセル</button>
        <button className="btn small primary" onClick={() => onSave(r)}>保存</button>
      </div>
    </div>
  );
}

function PackRow({ pack }: { pack: KoushuPack }) {
  const { data, update, today, openLessonEditor } = useApp();
  const st = koushuStats(data, pack, today);
  return (
    <div className="pack">
      <div className="pack-title">
        {SEASON_ICON[pack.season]} {pack.year} {SEASON_LABEL[pack.season]}　{pack.count}コマ
      </div>
      <div className="pack-stats">
        <span>実施 {st.done}</span>
        <span>予定 {st.planned}</span>
        {st.pending > 0 && <span>振替未定 {st.pending}</span>}
        <span className={st.unscheduled > 0 ? 'strong' : ''}>未定 {st.unscheduled}</span>
      </div>
      {pack.memo && <div className="muted small">{pack.memo}</div>}
      <div className="row-wrap end">
        <button
          className="btn small danger"
          onClick={() => {
            const n = data.lessons.filter((l) => l.koushuId === pack.id).length;
            if (n > 0) return alert(`この講習のコマが${n}件あります。先にコマを削除してください。`);
            if (confirm('この講習を削除しますか？')) update((d) => ({ ...d, koushu: d.koushu.filter((k) => k.id !== pack.id) }));
          }}
        >
          削除
        </button>
        <div className="spacer" />
        <button className="btn small primary" onClick={() => openLessonEditor({ studentId: pack.studentId, kind: 'koushu', koushuId: pack.id })}>
          ＋コマを入れる
        </button>
      </div>
    </div>
  );
}

function PackForm({ onSave, onCancel }: { onSave: (p: KoushuPack) => void; onCancel: () => void }) {
  const { today } = useApp();
  const month = Number(today.slice(5, 7));
  const guess: Season = month >= 10 || month <= 1 ? 'winter' : month <= 4 ? 'spring' : 'summer';
  const [season, setSeason] = useState<Season>(guess);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [count, setCount] = useState(10);
  const [memo, setMemo] = useState('');
  return (
    <div className="subform">
      <div className="field">
        <span>講習</span>
        <div className="seg">
          {(['spring', 'summer', 'winter'] as Season[]).map((x) => (
            <button key={x} className={season === x ? 'on' : ''} onClick={() => setSeason(x)}>
              {SEASON_ICON[x]}{SEASON_LABEL[x]}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>年</span>
        <NumField value={year} min={2000} max={2100} onChange={setYear} />
      </label>
      <label className="field">
        <span>購入コマ数</span>
        <NumField value={count} min={1} max={200} onChange={setCount} />
      </label>
      <label className="field">
        <span>メモ</span>
        <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="例: 数学6・英語4" />
      </label>
      <div className="row-wrap end">
        <div className="spacer" />
        <button className="btn small" onClick={onCancel}>キャンセル</button>
        <button className="btn small primary" onClick={() => onSave({ id: newId(), studentId: '', season, year, count, memo: memo.trim() })}>
          登録
        </button>
      </div>
    </div>
  );
}
