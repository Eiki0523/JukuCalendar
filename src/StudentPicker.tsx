import { useState } from 'react';
import type { Student } from './types.ts';

/**
 * 生徒を選ぶ。タップすると一覧がズラっと開き、選ぶと閉じる。名前は生徒の色。
 * noneLabel を渡すと「生徒なし」も選べる（value は ''）。
 */
export function StudentPicker({
  students,
  value,
  onChange,
  noneLabel,
}: {
  students: Student[];
  value: string;
  onChange: (id: string) => void;
  noneLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const cur = students.find((s) => s.id === value);
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <div className="student-picker">
      <button className="picker-btn" onClick={() => setOpen(!open)}>
        <span className="dot" style={{ background: cur?.color ?? '#ccc' }} />
        <span className="grow" style={{ color: cur?.color, fontWeight: cur ? 700 : undefined }}>
          {cur?.name ?? noneLabel ?? '選んでください'}
        </span>
        <span className="muted">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="picker-list no-swipe">
          {noneLabel && (
            <button className={`picker-item ${value === '' ? 'on' : ''}`} onClick={() => pick('')}>
              <span className="dot" style={{ background: '#ccc' }} />
              <span className="grow muted">{noneLabel}</span>
              {value === '' && <span>✓</span>}
            </button>
          )}
          {students.map((s) => (
            <button key={s.id} className={`picker-item ${s.id === value ? 'on' : ''}`} onClick={() => pick(s.id)}>
              <span className="dot" style={{ background: s.color }} />
              <span className="grow" style={{ color: s.color }}>{s.online ? '💻' : ''}{s.name}</span>
              {s.id === value && <span>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
