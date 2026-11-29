import { PALETTE, useApp } from './context.ts';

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
    if (s.id !== excludeStudentId && !s.archived) usedBy.set(s.color.toLowerCase(), s.name);
  }

  return (
    <div className="color-grid">
      {PALETTE.map((c) => {
        const user = usedBy.get(c.toLowerCase());
        const current = value.toLowerCase() === c.toLowerCase();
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
      <div className="color-grid-note">✓ はほかの生徒が使っている色</div>
    </div>
  );
}

/** まだ誰も使っていない最初の色 */
export function firstFreeColor(usedColors: string[]): string {
  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  return PALETTE.find((c) => !used.has(c.toLowerCase())) ?? PALETTE[usedColors.length % PALETTE.length];
}
