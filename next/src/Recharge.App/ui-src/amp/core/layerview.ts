/**
 * G1: how strongly each editor layer is drawn (0.1..1). A view aid only: kept by the editor, never in the map file (the
 * file's `amp.layerDefs` stays as it was). Pure: no DOM.
 */

export const OPACITY_MIN = 0.1;
export type LayerOpacity = Readonly<Record<string, number>>;

/** A usable opacity: a number clamped to OPACITY_MIN..1 (anything else is 1). */
export function clampOpacity(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.max(OPACITY_MIN, Math.min(1, n)) * 100) / 100;
}

/** A layer's opacity (1 when never set). */
export const opacityOf = (table: LayerOpacity, id: string): number => (id in table ? clampOpacity(table[id]) : 1);

/** A new table with one layer's opacity set; full opacity drops the entry so the table only lists faded layers. */
export function withOpacity(table: LayerOpacity, id: string, v: unknown): Record<string, number> {
  const out: Record<string, number> = { ...table };
  const o = clampOpacity(v);
  if (o >= 1) delete out[id]; else out[id] = o;
  return out;
}

/** Whether any layer is faded (the editor then draws layer by layer). */
export const anyFaded = (table: LayerOpacity): boolean => Object.values(table).some((v) => clampOpacity(v) < 1);

/** "60%" */
export const opacityText = (v: number): string => Math.round(clampOpacity(v) * 100) + '%';
