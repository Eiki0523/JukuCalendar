import { useEffect, useRef, useState } from 'react';

/**
 * 下スワイプで閉じる（下から出る画面用）。どこを触っても OK。
 * 中の一覧がスクロール途中なら、まず上までスクロールしてから引っぱれる。
 * リール（.reel）の上から始めたときは、リールを回す操作なので閉じない。
 */
export function useSwipeDown(onClose: () => void, threshold = 70) {
  const [dragY, setDragY] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    let lastY = 0;
    let base: number | null = null; // 引っぱり始めた位置
    let dy = 0;
    let ignore = false;
    const start = (e: TouchEvent) => {
      lastY = e.touches[0].clientY;
      base = null;
      dy = 0;
      ignore = !!(e.target as HTMLElement).closest('.reel, .no-swipe');
    };
    const move = (e: TouchEvent) => {
      if (ignore) return;
      const y = e.touches[0].clientY;
      const list = scrollRef.current;
      const inList = list?.contains(e.target as Node);
      if (base === null && y > lastY && (!inList || list!.scrollTop <= 0)) base = lastY;
      lastY = y;
      if (base === null) return;
      e.preventDefault(); // 一覧のスクロールやページのバウンドを止める
      dy = Math.max(0, y - base);
      setDragY(dy);
    };
    const end = () => {
      if (base === null) return;
      base = null;
      if (dy > threshold) closeRef.current();
      dy = 0;
      setDragY(0);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [threshold]);

  /** 引っぱっている間の見た目（そのまま style に渡す） */
  const dragStyle = dragY ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined;

  return { sheetRef, scrollRef, dragY, setDragY, dragStyle };
}
