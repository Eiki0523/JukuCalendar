import { DEFAULT_COLORS, PALETTE, useApp } from './context.ts';

/** 色のグリッド。ほかの生徒が使っている色は ✓ を付けて選べなくする */
export function ColorGrid({
  value,
  excludeStudentId,
  onPick,
}: {
  value: string;
  excludeStudentId?: string;
  onPick: (color: string) => void;
}) {
  const { data } = useApp();
  const usedBy = new Map<string, string>();
  for (const s of data.students) {
    // 前のパレットで選んだ色など、グリッドに無い色は一番近いマスを使用中にする
    if (s.id !== excludeStudentId && !s.archived) usedBy.set(nearestInPalette(s.color), s.name);
  }

  return (
    <div className="color-grid-wrap">
    <div className="color-grid">
      {PALETTE.map((c) => {
        const user = usedBy.get(c.toLowerCase());
        const current = nearestInPalette(value) === c.toLowerCase();
        return (
          <button
            key={c}
            className={`color-cell ${current ? 'current' : ''}`}
            style={{ background: c }}
            disabled={!!user}
            title={user ? `${user}が使用中` : undefined}
            aria-label={user ? `${user}が使用中` : c}
            onClick={() => onPick(c)}
          >
            {user ? '✓' : current ? '●' : ''}
          </button>
        );
      })}
    </div>
    <div className="color-grid-note">✓ はほかの生徒が使っている色</div>
    </div>
  );
}

/** まだ誰も使っていない最初の色 */
export function firstFreeColor(usedColors: string[]): string {
  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  return (
    DEFAULT_COLORS.find((c) => !used.has(c.toLowerCase())) ??
    PALETTE.find((c) => !used.has(c.toLowerCase())) ??
    PALETTE[usedColors.length % PALETTE.length]
  );
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** グリッドの中で一番近い色（小文字） */
function nearestInPalette(color: string): string {
  const [r, g, b] = rgb(color);
  let best = PALETTE[0];
  let bestD = Infinity;
  for (const c of PALETTE) {
    const [r2, g2, b2] = rgb(c);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best.toLowerCase();
}
