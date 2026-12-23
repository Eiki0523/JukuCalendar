import { useMemo, useState } from 'react';
import type { CreditUse, Lesson, LessonKind, Student } from './types.ts';
import { KIND_LABEL, SEASON_LABEL } from './types.ts';
import { useApp, type LessonEditorInit } from './context.ts';
import { addMinutes, duration, longDate, monthOf, shortDate } from './date.ts';
import { autoNotes, creditsFor, deleteLesson, isTransfer, findConflicts, findTightNeighbors, newId, TIGHT_GAP_MIN, transferTargets } from './logic.ts';
import { studentName } from './display.ts';
import { DEFAULT_START, MinutesReel, TimeReel } from './TimeReel.tsx';
import { useSwipeDown } from './useSwipeDown.ts';
import { StudentPicker } from './StudentPicker.tsx';
import { CountBadge } from './DaySheet.tsx';

export function LessonEditor({ init, onClose }: { init: LessonEditorInit; onClose: () => void }) {
  const { data, update, today, openStudent, openLessonEditor, jumpToDate } = useApp();
  const editing = init.lesson;
  const isTransferMode = !!init.transferUses?.length;
  const isMove = !!init.move && !!editing;
  const students = data.students.filter((s) => !s.archived || s.id === editing?.studentId);

  const [studentId, setStudentId] = useState(editing?.studentId ?? init.studentId ?? students[0]?.id ?? '');
  const student = data.students.find((s) => s.id === studentId);
  const baseMin = student?.lessonMinutes ?? 60;

  const [kind, setKind] = useState<LessonKind>(editing?.kind ?? init.kind ?? 'regular');
  const [koushuId, setKoushuId] = useState(editing?.koushuId ?? init.koushuId ?? '');
  const [date, setDate] = useState(isTransferMode ? '' : (editing?.date ?? init.date ?? today));
  // 振替は「未定」から始まる。日付を選んだら振替先になる
  const undecided = isTransferMode && !date;
  const [start, setStart] = useState(editing?.start ?? init.start ?? DEFAULT_START);
  // 再振替で消す振替コマ（例: 元 → A → B のときの A）
  const replaced = init.replacesLessonId ? data.lessons.find((l) => l.id === init.replacesLessonId) : undefined;
  const sameLength = editing ?? replaced; // 再振替は、動かす前の長さのまま
  const initialMin = sameLength
    ? duration(sameLength.start, sameLength.end)
    : isTransferMode
      ? init.transferUses!.reduce((s, u) => s + u.minutes, 0)
      : baseMin;
  const [minutes, setMinutes] = useState(initialMin);
  const [uses, setUses] = useState<CreditUse[]>(editing?.creditUses ?? init.transferUses ?? []);
  const [note, setNote] = useState(editing?.note ?? '');
  // 振替の理由（休んだ理由）。振替元のコマのメモとして残す
  const sourceNote = data.lessons.find((l) => l.id === init.transferUses?.[0]?.fromLessonId)?.note ?? '';
  const [reason, setReason] = useState(sourceNote);
  const [absorbDismissed, setAbsorbDismissed] = useState(false);

  // 編集中のコマの最新の状態（振替未定にした直後なども反映）
  const live = editing ? (data.lessons.find((l) => l.id === editing.id) ?? editing) : undefined;
  const absent = live?.status === 'absent';

  const end = addMinutes(start, minutes);
  const packs = data.koushu.filter((k) => k.studentId === studentId);
  const credits = useMemo(
    // 再振替のときは、消す振替コマが使っている分を「まだ使っていない」として数える
    () => (studentId ? creditsFor(data, studentId, editing?.id ?? init.replacesLessonId) : []),
    [data, studentId, editing?.id, init.replacesLessonId],
  );
  const usable = credits.filter(
    (c) => c.lesson.id !== editing?.id && (c.remaining > 0 || uses.some((u) => u.fromLessonId === c.lesson.id)),
  );
  const usedTotal = uses.reduce((s, u) => s + u.minutes, 0);
  // 振替のコマ（預かりでコマ全体をまかなう）か。違えば、預かりは「長くした分の吸収」
  const transferLike = isTransferMode || (!!editing && isTransfer(editing));
  const extraMin = minutes - baseMin;
  const showAbsorb =
    !isTransferMode && !absent && extraMin > 0 && usedTotal < extraMin && usable.length > 0 && !absorbDismissed;

  const changeStudent = (id: string) => {
    setStudentId(id);
    setUses(isTransferMode ? uses : []);
    setKoushuId('');
    const s = data.students.find((x) => x.id === id);
    if (s && !editing && !isTransferMode) setMinutes(s.lessonMinutes);
  };

  const setUse = (fromLessonId: string, min: number) => {
    const rest = uses.filter((u) => u.fromLessonId !== fromLessonId);
    setUses(min > 0 ? [...rest, { fromLessonId, minutes: min }] : rest);
  };

  /** 入力内容からコマを作る（保存前のチェック込み）。問題があれば null */
  const build = (): Lesson | null => {
    if (!studentId) return alert('生徒を選んでください'), null;
    if (minutes <= 0) return alert('終了時刻が開始時刻より前になっています'), null;
    if (kind === 'koushu' && !koushuId) return alert('どの講習のコマか選んでください'), null;
    // 元のコマと同じ日時に振り替えると、二重に入ってしまう
    const from = [replaced, ...(init.transferUses ?? []).map((u) => data.lessons.find((l) => l.id === u.fromLessonId))];
    if (from.some((l) => l && l.date === date && l.start === start)) {
      return alert('元のコマと同じ日時です。\n振替先の日付か時間を変えてください。\nまだ決まっていなければ「未定」にしてください。'), null;
    }
    for (const u of uses) {
      const c = credits.find((x) => x.lesson.id === u.fromLessonId);
      if (c && u.minutes > c.remaining) {
        return alert(`${shortDate(c.lesson.date)}の預かりは残り${c.remaining}分です`), null;
      }
    }
    if (!absent) {
      const cand = { id: editing?.id, date, start, end };
      const who = (ls: Lesson[]) => ls.map((c) => `${studentName(data, c.studentId)}（${c.start}〜${c.end}）`).join('、');
      // 振替元のコマは保存と同時に「お休み」になるので、重なり・空きのチェックから外す
      const leaving = new Set([...(init.transferUses?.map((u) => u.fromLessonId) ?? []), init.replacesLessonId ?? '']);
      const conflicts = findConflicts(data, cand).filter((l) => !leaving.has(l.id));
      if (conflicts.length && !confirm(`${who(conflicts)}と時間が被っています。\nこのまま登録しますか？`)) return null;
      const tight = findTightNeighbors(data, cand).filter((l) => !leaving.has(l.id));
      if (tight.length && !confirm(`${who(tight)}との間が${TIGHT_GAP_MIN}分以下です。\nこのまま登録しますか？`)) return null;
    }
    // 長さを戻したら、吸収していた分もいつもより長い分までに減らす
    let finalUses = uses.filter((u) => u.minutes > 0);
    if (!transferLike) {
      let cap = Math.max(0, minutes - baseMin);
      finalUses = finalUses
        .map((u) => {
          const m = Math.min(u.minutes, cap);
          cap -= m;
          return { ...u, minutes: m };
        })
        .filter((u) => u.minutes > 0);
    }
    const finalTotal = finalUses.reduce((s, u) => s + u.minutes, 0);
    const transfer = finalTotal > 0 && (transferLike || finalTotal >= minutes);
    // 通常授業は「何月分か」を記録（自動作成のコマは日付を動かしても元の月のまま）。振替は元の月で数える
    const quotaMonth = kind === 'regular' && !transfer ? (editing?.quotaMonth ?? monthOf(date)) : undefined;
    return {
      id: editing?.id ?? newId(),
      studentId,
      date,
      start,
      end,
      kind,
      status: live?.status ?? 'scheduled',
      ruleId: editing?.ruleId,
      quotaMonth,
      koushuId: kind === 'koushu' ? koushuId : undefined,
      creditUses: finalUses,
      transfer: transfer || undefined,
      note: note.trim(),
      edited: editing ? true : undefined,
      // 移動したら元の日を残す（備考に「1/1から移動」）
      history:
        isMove && date !== editing.date
          ? [...(editing.history ?? []), editing.date]
          : (editing?.history ?? (replaced ? [...(replaced.history ?? []), replaced.date] : undefined)),
    };
  };

  /** 振替元のコマをお休みにして、理由を残す（理由を変えていなければ、元のメモはそのまま） */
  const markSource = (l: Lesson): Lesson => {
    if (!init.transferUses?.some((u) => u.fromLessonId === l.id)) return l;
    const newNote = reason === sourceNote ? l.note : reason.trim();
    if (l.status === 'absent' && l.note === newNote) return l;
    return { ...l, status: 'absent', note: newNote, edited: true };
  };

  const save = () => {
    if (undecided) return leaveUndecided();
    const lesson = build();
    if (!lesson) return;
    update((d) => {
      const lessons = d.lessons
        .filter((l) => l.id !== lesson.id && l.id !== init.replacesLessonId)
        .map(markSource);
      return { ...d, lessons: [...lessons, lesson] };
    });
    onClose();
    // 移動したら、動かした先の日を開く
    if (isMove && lesson.date !== editing.date) jumpToDate(lesson.date);
  };

  /** 振替先は未定にする: 振替元を預かりコマ（お休み）にして閉じる。再振替なら動かしていた振替コマを消す */
  const leaveUndecided = () => {
    update((d) => ({
      ...d,
      lessons: d.lessons
        .filter((l) => l.id !== init.replacesLessonId)
        .map(markSource),
    }));
    onClose();
  };

  const setStatus = (status: Lesson['status']) =>
    update((d) => ({
      ...d,
      lessons: d.lessons.map((x) => (x.id === editing!.id ? { ...x, status, edited: true } : x)),
    }));

  const targets = live && absent ? transferTargets(data, live.id) : [];
  const ownCredit = live && absent ? creditsFor(data, live.studentId).find((c) => c.lesson.id === live.id) : undefined;
  const sources = (live?.creditUses ?? [])
    .map((u) => data.lessons.find((x) => x.id === u.fromLessonId))
    .filter((x): x is Lesson => !!x);
  const notes = live ? autoNotes(data, live) : [];

  // 下スワイプで閉じる（入力した内容は保存しない）
  const swipe = useSwipeDown(onClose, 90);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" ref={swipe.sheetRef} style={swipe.dragStyle} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <button className="btn link" onClick={onClose}>キャンセル</button>
          <div className="modal-title">
            {absent ? '振替未定' : isMove ? '別の日へ移動' : editing ? '授業' : isTransferMode ? '振替先を入れる' : '授業を追加'}
          </div>
          {absent ? <div style={{ width: 60 }} /> : <button className="btn link strong" onClick={save}>保存</button>}
        </div>
        <div className="modal-body" ref={swipe.scrollRef}>
          {isMove && live && (
            <div className="info">
              {longDate(live.date)} {live.start}〜{live.end} のコマを動かします。
              <br />
              振替にはならず、元の月の回数のまま数えます。
            </div>
          )}

          {live && !isMove && (
            <>
              {/* どのコマか */}
              <div className="lesson-card" style={{ borderColor: student?.color }}>
                <div className="lc-name">
                  <span className="dot" style={{ background: student?.color }} />
                  <span style={{ color: student?.color }}>{student?.name}</span>
                  <CountBadge lesson={live} />
                </div>
                <div className="lc-time">
                  {longDate(live.date)}　{live.start}〜{live.end}
                  <span className="muted">（{duration(live.start, live.end)}分）</span>
                </div>
                {absent && (
                  <div className={`lc-status ${targets.length ? '' : 'pending'}`}>
                    {targets.length ? `振替済み → ${targets.map((t) => shortDate(t.date)).join('・')}` : '❗ 振替未定（預かりコマ）'}
                    {ownCredit && ownCredit.remaining > 0 && targets.length > 0 && `　残り${ownCredit.remaining}分預かり`}
                  </div>
                )}
                {notes.map((n) => (
                  <div className="lc-note" key={n}>{n}</div>
                ))}
              </div>

              {/* よく使う操作は大きく */}
              {!absent && (
                <div className="action-grid">
                  <button
                    className="action-tile"
                    onClick={() =>
                      openLessonEditor({
                        studentId: live.studentId,
                        date: live.date,
                        start: live.start,
                        kind: live.kind,
                        koushuId: live.koushuId,
                        // 振替のコマをさらに動かすときは、元のコマの預かりを使い、このコマは消す（カレンダーに残さない）
                        ...(isTransfer(live)
                          ? { transferUses: live.creditUses, replacesLessonId: live.id }
                          : { transferUses: [{ fromLessonId: live.id, minutes: duration(live.start, live.end) }] }),
                      })
                    }
                  >
                    <span className="at-icon">🔁</span>
                    <span className="at-label">振替</span>
                    <span className="at-sub">休み → 別の日に</span>
                  </button>
                  <button className="action-tile" onClick={() => openLessonEditor({ lesson: live, move: true })}>
                    <span className="at-icon">📅</span>
                    <span className="at-label">移動</span>
                    <span className="at-sub">日・時間を変える</span>
                  </button>
                </div>
              )}
              {absent && targets.length === 0 && (
                <div className="action-grid">
                  {ownCredit && ownCredit.remaining > 0 && (
                    <button
                      className="action-tile"
                      onClick={() =>
                        openLessonEditor({
                          studentId: live.studentId,
                          kind: live.kind,
                          koushuId: live.koushuId,
                          transferUses: [{ fromLessonId: live.id, minutes: ownCredit.remaining }],
                        })
                      }
                    >
                      <span className="at-icon">📆</span>
                      <span className="at-label">振替先を入れる</span>
                    </button>
                  )}
                  <button className="action-tile" onClick={() => setStatus('scheduled')}>
                    <span className="at-icon">↩️</span>
                    <span className="at-label">振替未定を取り消す</span>
                  </button>
                </div>
              )}

              {/* 移動先・生徒ページへのリンクは一覧の形 */}
              <div className="link-list">
                {targets.map((t) => (
                  <button key={t.id} className="link-row" onClick={() => jumpToDate(t.date)}>
                    <span>振替先 {shortDate(t.date)} を見る</span>
                    <span className="chev">›</span>
                  </button>
                ))}
                {sources.map((src) => (
                  <button key={src.id} className="link-row" onClick={() => jumpToDate(src.date)}>
                    <span>振替元 {shortDate(src.date)} を見る</span>
                    <span className="chev">›</span>
                  </button>
                ))}
                <button className="link-row" onClick={() => openStudent(live.studentId)}>
                  <span>{student?.name} の生徒ページ</span>
                  <span className="chev">›</span>
                </button>
              </div>
            </>
          )}

          {isTransferMode && (
            <div className="info">
              振替元:{' '}
              {init.transferUses!.map((u) => {
                const src = data.lessons.find((l) => l.id === u.fromLessonId);
                return src ? `${longDate(src.date)} ${src.start}（${u.minutes}分）` : '';
              })}
              <br />
              {undecided
                ? '日付を選ばずに保存すると、振替未定（預かりコマ）になります。'
                : '保存すると振替元は薄く表示され、その日の詳細でタップすると振替先まで矢印が出ます。'}
            </div>
          )}

          {isTransferMode && (
            <label className="field">
              <span>理由</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例: 部活、体調不良" />
            </label>
          )}

          {/* 振替未定のコマは時間などを変えても意味がないので、上のボタンだけ */}
          {!absent && (
          <>
          {/* もうある授業は上のカードに名前が出ているので、生徒の欄は出さない */}
          {(!editing || isMove) && (
          <div className="field">
            <span>生徒</span>
            {students.length === 0 ? (
              <div className="hint">先に生徒を登録してください</div>
            ) : editing || isTransferMode ? (
              // もうある授業は生徒を変えない（コマ目の数え方や預かりがずれるので。間違えたら消して入れ直す）
              <div className="student-fixed" style={{ color: student?.color }}>{student?.name}</div>
            ) : (
              <StudentPicker students={students} value={studentId} onChange={changeStudent} />
            )}
          </div>
          )}

          {/* 種類は新しく入れるときだけ選ぶ。振替は元のコマの種類のまま、もうある授業は変えない（月の回数の数え方がずれるので） */}
          {!isTransferMode && !editing && (
          <div className="field">
            <span>種類</span>
            <div className="seg">
              {(['regular', 'extra', 'koushu'] as LessonKind[]).map((k) => (
                <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                  {k === 'extra' ? '➕' : ''}
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          )}
          {kind === 'koushu' && !isTransferMode && !editing && (
            <label className="field">
              <span>講習</span>
              {packs.length === 0 ? (
                <div className="hint">生徒ページで講習（何コマ買ったか）を先に登録してください</div>
              ) : (
                <select value={koushuId} onChange={(e) => setKoushuId(e.target.value)}>
                  <option value="">選んでください</option>
                  {packs.map((p) => (
                    <option key={p.id} value={p.id}>{p.year} {SEASON_LABEL[p.season]}（{p.count}コマ）</option>
                  ))}
                </select>
              )}
            </label>
          )}

          {/* 日付を選ぶのは、新しく入れるとき・振替先・移動のときだけ（ふつうの編集では日付を変えない） */}
          {(!editing || isMove) && (
            <div className="field">
              <span>日付</span>
              {isTransferMode ? (
                <div className="row-wrap nowrap">
                  <button type="button" className={`btn toggle ${undecided ? 'chosen' : ''}`} onClick={() => setDate('')}>未定</button>
                  {/* iPhone は空の日付欄に何も出ないので、代わりの文字を重ねる */}
                  <div className={`date-pick ${undecided ? 'no-date' : ''}`}>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                    {undecided && <span>日付を選ぶ</span>}
                  </div>
                </div>
              ) : (
                <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              )}
            </div>
          )}

          {/* 振替未定なら、時間とメモ（振替先のコマのもの）は要らない */}
          {!undecided && (
          <>
          <div className="field">
            <span>時間</span>
            <div className="time-line">
              <TimeReel value={start} onChange={setStart} />
              <span className="tilde">〜</span>
              <span className="end-time">{end}</span>
              <div className="dur-field">
                <MinutesReel value={minutes} base={baseMin} onChange={setMinutes} />
                <span className="muted">分</span>
              </div>
            </div>
            <div className="hint">リールは長押しで好きな数字を入力できます</div>
          </div>

          {showAbsorb && (
            <div className="absorb">
              <div className="absorb-title">いつもより{extraMin}分長いです。どこから{extraMin - usedTotal}分取りますか？</div>
              {usable
                .filter((c) => c.remaining > 0)
                .map((c) => (
                  <button
                    key={c.lesson.id}
                    className="btn block"
                    onClick={() =>
                      setUse(
                        c.lesson.id,
                        Math.min(c.remaining, extraMin - usedTotal + (uses.find((u) => u.fromLessonId === c.lesson.id)?.minutes ?? 0)),
                      )
                    }
                  >
                    {shortDate(c.lesson.date)} {c.lesson.start}の預かり（残り{c.remaining}分）
                  </button>
                ))}
              <button className="btn block muted" onClick={() => setAbsorbDismissed(true)}>預かりから取らない</button>
            </div>
          )}

          {/* 長くした分を預かりから取ったときの表示（✕で取り消し）。振替のコマ自体は対象外 */}
          {!transferLike && uses.length > 0 && (
            <div className="absorb-done">
              {uses.map((u) => {
                const c = credits.find((x) => x.lesson.id === u.fromLessonId);
                return (
                  <div key={u.fromLessonId} className="row-wrap nowrap">
                    <span className="grow">{c ? shortDate(c.lesson.date) : '?'}の預かりから{u.minutes}分</span>
                    <button className="btn small" onClick={() => setUse(u.fromLessonId, 0)}>✕</button>
                  </div>
                );
              })}
            </div>
          )}

          <label className="field">
            <span>メモ</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={isTransferMode ? '' : '例: 10/28 用事'} />
          </label>
          </>
          )}
          </>
          )}

          {editing && !isMove && (
            <button
              className="text-danger"
              onClick={() => {
                const msg = targets.length
                  ? 'このコマは振替元です。削除すると振替先の「〇/〇分の振替」表示が消えます。削除しますか？'
                  : 'このコマを削除しますか？';
                if (confirm(msg)) {
                  update((d) => deleteLesson(d, editing.id));
                  onClose();
                }
              }}
            >
              このコマを削除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
