import { useState } from 'react';
import type { TestEvent } from './types.ts';
import { useApp, type TestEditorInit } from './context.ts';
import { newId } from './logic.ts';
import { useSwipeDown } from './useSwipeDown.ts';

export function TestEditor({ init, onClose }: { init: TestEditorInit; onClose: () => void }) {
  const { data, update, today } = useApp();
  const t = init.test;
  const [studentId, setStudentId] = useState(t?.studentId ?? init.studentId ?? '');
  const [name, setName] = useState(t?.name ?? '');
  const [startDate, setStartDate] = useState(t?.startDate ?? init.date ?? today);
  const [endDate, setEndDate] = useState(t?.endDate ?? init.date ?? today);
  const [memo, setMemo] = useState(t?.memo ?? '');

  const save = () => {
    if (!name.trim()) return alert('名前を入れてください（例: 期末テスト）');
    const ev: TestEvent = {
      id: t?.id ?? newId(),
      studentId: studentId || undefined,
      name: name.trim(),
      startDate,
      endDate: endDate < startDate ? startDate : endDate,
      memo: memo.trim(),
    };
    update((d) => ({ ...d, tests: [...d.tests.filter((x) => x.id !== ev.id), ev] }));
    onClose();
  };

  // 下スワイプで閉じる（入力した内容は保存しない）
  const swipe = useSwipeDown(onClose, 90);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" ref={swipe.sheetRef} style={swipe.dragStyle} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <button className="btn link" onClick={onClose}>キャンセル</button>
          <div className="modal-title">{t ? 'テスト等を編集' : 'テスト等を追加'}</div>
          <button className="btn link strong" onClick={save}>保存</button>
        </div>
        <div className="modal-body" ref={swipe.scrollRef}>
          <label className="field">
            <span>生徒</span>
            <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">（生徒に関係ない予定）</option>
              {data.students.filter((s) => !s.archived).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>名前</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 期末テスト、進研模試" />
          </label>
          <div className="field">
            <span>期間</span>
            <div className="row-wrap">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
              />
              <span className="muted">〜</span>
              <input type="date" value={endDate} min={startDate} onChange={(e) => e.target.value && setEndDate(e.target.value)} />
            </div>
          </div>
          <label className="field">
            <span>メモ</span>
            <textarea rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="範囲など" />
          </label>
          {t && (
            <button
              className="btn block danger"
              onClick={() => {
                if (confirm(`「${t.name}」を削除しますか？`)) {
                  update((d) => ({ ...d, tests: d.tests.filter((x) => x.id !== t.id) }));
                  onClose();
                }
              }}
            >
              削除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
