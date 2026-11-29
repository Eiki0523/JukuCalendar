import { useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';

const ACTION_W = 88;

/** 左にスワイプするとボタンが出る行 */
export function SwipeRow({
  children,
  onTap,
  className = 'list-row clickable',
  outerClassName = '',
  actionLabel,
  onAction,
}: {
  children: ReactNode;
  onTap?: () => void;
  /** 中身の行に付けるクラス（既定: タップできる行） */
  className?: string;
  /** 外側（削除ボタンを含む枠）に付けるクラス */
  outerClassName?: string;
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
      onTap?.();
    }
  };

  return (
    <div className={`swipe-row ${outerClassName}`}>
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
        className={`${className} swipe-content`}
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
