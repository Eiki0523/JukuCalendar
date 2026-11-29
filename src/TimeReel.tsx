import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

const ITEM_H = 34;
/** 開始時刻の初期値 */
export const DEFAULT_START = '18:00';
const HOURS = Array.from({ length: 14 }, (_, i) => i + 9); // 9〜22時
const MINUTES = [0, 15, 30, 45];
const pad = (n: number) => String(n).padStart(2, '0');

/** 開始時刻のリール（左=時・1時間おき、右=分・15分おき）。長押しで好きな数字を打てる */
export function TimeReel({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, m] = value.split(':').map(Number);
  // 両方のリールがほぼ同時に止まっても、片方の変更を消さないよう最新の値を覚えておく
  const latest = useRef(value);
  latest.current = value;
  const set = (part: 0 | 1, n: number) => {
    const hm = latest.current.split(':').map(Number);
    hm[part] = n;
    latest.current = hm.map(pad).join(':');
    onChange(latest.current);
  };
  return (
    <div className="reel-pair">
      <Reel items={numItems(HOURS, h)} value={h} input={{ max: 23 }} onChange={(n) => set(0, n)} />
      <span className="reel-colon">:</span>
      <Reel items={numItems(MINUTES, m)} value={m} input={{ max: 59 }} onChange={(n) => set(1, n)} />
    </div>
  );
}

/** 授業の分数のリール（60/90/120 と生徒の1コマ）。長押しで好きな数字 */
export function MinutesReel({ value, base, onChange }: { value: number; base?: number; onChange: (n: number) => void }) {
  const list = [60, 90, 120, ...(base ? [base] : [])];
  return <Reel items={numItems(list, value, false)} value={value} input={{ min: 5, max: 600 }} onChange={onChange} width={60} />;
}

/** 数字のリール項目。半端な値（長押しで打った 10分 など）もリールに並べる */
function numItems(list: number[], value: number, zeroPad = true): ReelItem<number>[] {
  const all = Array.from(new Set([...list, value])).sort((a, b) => a - b);
  return all.map((n) => ({ value: n, label: zeroPad ? pad(n) : String(n) }));
}

export interface ReelItem<T> {
  value: T;
  label: string;
  color?: string;
}

/**
 * ドラムロール式のリール。上と下はつながっていて、ぐるぐる回せる（項目が3つ以上のとき）。
 * input を渡すと、長押しで数字を打てる。
 */
export function Reel<T extends string | number>({
  items,
  value,
  onChange,
  input,
  width = 52,
  className = '',
}: {
  items: ReelItem<T>[];
  value: T;
  onChange: (v: T) => void;
  input?: { min?: number; max: number };
  width?: number | string;
  className?: string;
}) {
  const n = items.length;
  const loop = n >= 3;
  // ループは同じ並びを何周分も並べて、止まるたびに真ん中の周へこっそり戻す
  const copies = loop ? Math.max(7, 2 * Math.ceil(30 / n) + 1) : 1;
  const mid = Math.floor(copies / 2);
  const rows = Array.from({ length: n * copies }, (_, i) => items[i % n]);
  const valueIdx = Math.max(0, items.findIndex((it) => it.value === value));

  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const settle = useRef<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  const rowAt = () => Math.max(0, Math.min(rows.length - 1, Math.round((ref.current?.scrollTop ?? 0) / ITEM_H)));

  // 値に合わせてリールを回す（今見えている行がすでにその値なら動かさない）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || n === 0) return;
    const row = rowAt();
    const nearEdge = loop && (row < n || row >= rows.length - n);
    if (!nearEdge && row % n === valueIdx && Math.abs(el.scrollTop - row * ITEM_H) < 2) return;
    el.scrollTop = (mid * n + valueIdx) * ITEM_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueIdx, n]);

  useEffect(
    () => () => {
      if (settle.current !== null) window.clearTimeout(settle.current);
    },
    [],
  );

  const onScroll = () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el || n === 0) return;
      const idx = rowAt() % n;
      // 端に近づかないよう真ん中の周へ戻す（見た目は変わらない）
      if (loop) el.scrollTop = (mid * n + idx) * ITEM_H;
      if (items[idx].value !== value) onChange(items[idx].value);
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
    if (!input) return;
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
    const num = Number(text);
    if (input && text.trim() !== '' && Number.isInteger(num) && num >= (input.min ?? 0) && num <= input.max && num !== value) {
      onChange(num as T);
    }
    setEditing(false);
  };

  return (
    <div className={`reel ${className}`} style={{ width }}>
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
        {rows.map((it, i) => (
          <div
            key={i}
            className={`reel-item ${it.value === value ? 'on' : ''}`}
            style={it.color ? { color: it.color } : undefined}
            onClick={() => ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' })}
          >
            {it.label}
          </div>
        ))}
        <div style={{ height: ITEM_H }} />
      </div>
      {input && (
        <input
          ref={inputRef}
          className={`reel-input ${editing ? 'show' : ''}`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={String(input.max).length}
          value={text}
          placeholder={String(value)}
          onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          tabIndex={editing ? 0 : -1}
        />
      )}
    </div>
  );
}
