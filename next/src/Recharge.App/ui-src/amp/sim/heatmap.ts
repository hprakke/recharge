/**
 * B8: the death heatmap. Every place the playtest player died (across runs, until cleared) is binned into squares of
 * level units; the overlay paints each square by how many deaths it holds, so the deadliest spots stand out. Pure maths
 * here; the editor draws it.
 */

export const HEAT_BIN = 32;
/** Deaths kept (the oldest go first). */
export const HEAT_MAX = 5000;

export interface HeatBin { x: number; y: number; count: number }
export interface Heat { bins: HeatBin[]; max: number; total: number }

/** Deaths binned into squares of `bin` level units (x, y: the square's bottom-left corner), the busiest first. */
export function binDeaths(points: ReadonlyArray<{ x: number; y: number }>, bin = HEAT_BIN): Heat {
  const by = new Map<string, HeatBin>();
  let total = 0;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const bx = Math.floor(p.x / bin) * bin, by_ = Math.floor(p.y / bin) * bin;
    const k = bx + ',' + by_;
    const b = by.get(k);
    if (b) b.count++; else by.set(k, { x: bx, y: by_, count: 1 });
    total++;
  }
  const bins = [...by.values()].sort((a, b) => b.count - a.count || a.x - b.x || a.y - b.y);
  return { bins, max: bins[0]?.count ?? 0, total };
}

/** The colour of a bin at heat t (0..1): yellow through orange to red, more opaque as it heats up. */
export function heatColor(t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const g = Math.round(220 * (1 - k));
  const a = (0.25 + 0.5 * k).toFixed(2);
  return 'rgba(255,' + g + ',40,' + a + ')';
}

/** Add deaths to a log, keeping at most `max` (the newest). */
export function addDeaths(log: Array<{ x: number; y: number }>, more: ReadonlyArray<{ x: number; y: number }>, max = HEAT_MAX): Array<{ x: number; y: number }> {
  const out = [...log, ...more.map((p) => ({ x: p.x, y: p.y }))];
  return out.length > max ? out.slice(out.length - max) : out;
}
