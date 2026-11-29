import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

const ITEM_H = 34;
/** 開始時刻の初期値 */
export const DEFAULT_START = '18:00';
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = [0, 15, 30, 45];

/** 開始時刻のリール（左=時・1時間おき、右=分・15分おき）。長押しで好きな数字を打てる */
export function TimeReel({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, m] = value.split(':').map(Number);
  // 両方のリールがほぼ同時に止まっても、片方の変更を消さないよう最新の値を覚えておく
  const latest = useRef(value);
  latest.current = value;
  const set = (part: 0 | 1, n: number) => {
    const hm = latest.current.split(':').map(Number);
    hm[part] = n;
    latest.current = hm.map((x) => String(x).padStart(2, '0')).join(':');
    onChange(latest.current);
  };
  return (
    <div className="reel-pair">
      <Wheel items={HOURS} value={h} max={23} onChange={(n) => set(0, n)} />
      <span className="reel-colon">:</span>
      <Wheel items={MINUTES} value={m} max={59} onChange={(n) => set(1, n)} />
    </div>
  );
}

function Wheel({ items: base, value, max, onChange }: { items: number[]; value: number; max: number; onChange: (n: number) => void }) {
  // 長押しで打った半端な数字（例: 10分）もリールに並べる
  const items = base.includes(value) ? base : [...base, value].sort((a, b) => a - b);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const settle = useRef<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  // 値に合わせてリールを回す
  useLayoutEffect(() => {
    const el = ref.current;
    const idx = items.indexOf(value);
    if (el && idx >= 0 && Math.abs(el.scrollTop - idx * ITEM_H) > 2) el.scrollTop = idx * ITEM_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, items.length]);

  useEffect(() => () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
  }, []);

  const onScroll = () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_H)));
      if (items[idx] !== value) onChange(items[idx]);
    }, 120);
  };

  // 長押し → 数字入力。キーボードを出すため、フォーカスは指を離したとき（iPhone はタイマーからだと出ない）
  const timer = useRef<number | null>(null);
  const armed = useRef(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const down = (e: PointerEvent) => {
    armed.current = false;
    origin.current = { x: e.clientX, y: e.clientY };
    clear();
    timer.current = window.setTimeout(() => {
      armed.current = true;
      navigator.vibrate?.(15);
      setText('');
      setEditing(true);
    }, 500);
  };
  const move = (e: PointerEvent) => {
    if (origin.current && Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 8) clear();
  };
  const up = () => {
    clear();
    if (armed.current) {
      armed.current = false;
      inputRef.current?.focus();
    }
  };

  const commit = () => {
    const n = Number(text);
    if (text.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= max && n !== value) onChange(n);
    setEditing(false);
  };

  return (
    <div className="reel">
      <div
        className="reel-scroll"
        ref={ref}
        onScroll={onScroll}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={clear}
        onPointerLeave={clear}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div style={{ height: ITEM_H }} />
        {items.map((n, i) => (
          <div
            key={n}
            className={`reel-item ${n === value ? 'on' : ''}`}
            onClick={() => ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' })}
          >
            {String(n).padStart(2, '0')}
          </div>
        ))}
        <div style={{ height: ITEM_H }} />
      </div>
      <input
        ref={inputRef}
        className={`reel-input ${editing ? 'show' : ''}`}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={2}
        value={text}
        placeholder={String(value).padStart(2, '0')}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        tabIndex={editing ? 0 : -1}
      />
    </div>
  );
}
