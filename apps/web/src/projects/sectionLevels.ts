/** `+2.80`, `±0.00`, `-1.20`: how levels are written on a building section. */
export function formatLevel(m: number): string {
  const v = Math.abs(m) < 0.005 ? 0 : m;
  return `${v === 0 ? '±' : v > 0 ? '+' : '-'}${Math.abs(v).toFixed(2)}`;
}

/** Slab height in px, proportional to storey height and clamped to stay clickable. */
export function slabHeightPx(heightM: number): number {
  return Math.round(Math.min(72, Math.max(44, heightM * 16)));
}
