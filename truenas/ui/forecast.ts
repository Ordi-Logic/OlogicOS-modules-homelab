export interface UsagePoint { ts: string; pct: number | null }

const DAY = 86_400_000;
const MIN_SPAN_DAYS = 7;
const MAX_HORIZON_DAYS = 3650;

/** Date de saturation par régression linéaire ; `null` si elle n'est pas estimable (moins de 7 jours, pente nulle ou négative). */
export function fullAt(points: UsagePoint[]): Date | null {
  const known = points.filter((p): p is { ts: string; pct: number } => p.pct !== null).map((p) => ({ x: Date.parse(p.ts) / DAY, y: p.pct }));
  if (known.length < 2 || known.at(-1)!.x - known[0]!.x < MIN_SPAN_DAYS) return null;
  const mx = known.reduce((a, p) => a + p.x, 0) / known.length;
  const my = known.reduce((a, p) => a + p.y, 0) / known.length;
  const slope = known.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / known.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (!(slope > 0)) return null;
  const last = known.at(-1)!;
  const days = Math.max(0, 100 - last.y) / slope;
  return days > MAX_HORIZON_DAYS ? null : new Date((last.x + days) * DAY);
}
