import { useEffect, useState } from 'react';

/**
 * 数字の入力欄。入力中は空欄も許し（「1」を消して「3」と打てる）、
 * フォーカスが外れたときに min〜max に収めて確定する。
 */
export function NumField({
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 1,
  fallback,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** 空欄のまま確定したときの値（省略時は元の値） */
  fallback?: number;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  const commit = () => {
    const n = Number(text);
    const v = text.trim() === '' || !Number.isFinite(n) ? (fallback ?? value) : Math.min(max, Math.max(min, Math.round(n)));
    setText(String(v));
    if (v !== value) onChange(v);
  };

  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(Math.round(n));
      }}
      onBlur={commit}
      onFocus={(e) => e.target.select()}
    />
  );
}
