/**
 * B3: turn or mirror a selection. The selected things move to their turned / mirrored cells inside the selection's
 * bounds (kept about its middle), and each value is turned or flipped too where its content type can (`rotate`, `flip`):
 * spikes, scenery, images, vines and trigger zones. Things that are not single cells (movers, arrows, moss, course parts)
 * cannot be moved this way, so a selection holding one is refused whole rather than half-turned. Pure: no DOM, no editor.
 */
import type { AmpMap } from './map.js';
import { contentLayerOf, layerIdOf } from './layers.js';
import { cellKey, parseKey } from './types.js';
import { contentOfLayer } from '../content/index.js';

export type TransformOp = 'ccw' | 'cw' | 'flipX' | 'flipY';

/** Content layers whose things span several cells or are keyed apart from their cell: never transformed. */
export const FIXED_LAYERS = new Set(['movers', 'arrows', 'moss', 'course']);

export interface TransformResult {
  /** The edits, removals first: apply in order as one undo step. */
  edits: Array<{ layer: string; key: string; value: unknown }>;
  /** Where the selected things are afterwards. */
  members: Array<{ layer: string; key: string }>;
  /** Why nothing was done (empty selection, a fixed thing, a locked layer, a cell in the way). */
  blocked?: string;
}

/** A cell offset (dx, dy) inside a w x h box after the op; the new box is (w, h) for flips and (h, w) for turns. */
export function transformOffset(dx: number, dy: number, w: number, h: number, op: TransformOp): [number, number] {
  if (op === 'flipX') return [w - 1 - dx, dy];
  if (op === 'flipY') return [dx, h - 1 - dy];
  // y is up: a quarter turn counter-clockwise takes (x, y) to (-y, x)
  if (op === 'ccw') return [h - 1 - dy, dx];
  return [dy, w - 1 - dx];
}

/** A vector (level units, y up) turned a quarter turn (`by` 1: counter-clockwise, -1: clockwise). */
export function turnVector(x: number, y: number, by: number): [number, number] {
  const q = ((by % 4) + 4) % 4;
  let a = x, b = y;
  for (let i = 0; i < q; i++) { const t = a; a = -b; b = t; }
  return [a + 0, b + 0];
}

export function transformSelection(map: AmpMap, selected: Array<{ layer: string; key: string }>, op: TransformOp): TransformResult {
  const seen = new Set<string>();
  const items: Array<{ layer: string; key: string; x: number; y: number; value: unknown }> = [];
  for (const m of selected) {
    const id = m.layer + '\u0000' + m.key;
    if (seen.has(id)) continue;
    seen.add(id);
    const value = map.get(m.layer, m.key);
    if (value === undefined) continue;
    if (FIXED_LAYERS.has(contentLayerOf(m.layer))) return { edits: [], members: selected, blocked: (contentOfLayer(m.layer)?.label ?? 'That') + ' cannot be turned or mirrored with a selection.' };
    const c = parseKey(m.key);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    items.push({ layer: m.layer, key: m.key, x: c.x, y: c.y, value });
  }
  if (!items.length) return { edits: [], members: [], blocked: 'Select something first.' };
  for (const it of items) if (map.layerDefs.find((l) => l.id === layerIdOf(it.layer))?.locked) return { edits: [], members: selected, blocked: 'Part of the selection is on a locked layer.' };

  const x0 = Math.min(...items.map((i) => i.x)), y0 = Math.min(...items.map((i) => i.y));
  const w = Math.max(...items.map((i) => i.x)) - x0 + 1, h = Math.max(...items.map((i) => i.y)) - y0 + 1;
  const turn = op === 'ccw' || op === 'cw';
  const nw = turn ? h : w, nh = turn ? w : h;
  // the turned box keeps the old box's middle (rounded down)
  const ox = x0 + Math.floor((w - nw) / 2), oy = y0 + Math.floor((h - nh) / 2);

  const moved = items.map((it) => {
    const [dx, dy] = transformOffset(it.x - x0, it.y - y0, w, h, op);
    const c = contentOfLayer(it.layer);
    let value = it.value;
    if (turn && c?.rotate) value = c.rotate(value, op === 'ccw' ? 1 : -1);
    else if (!turn && c?.flip) value = c.flip(value, op === 'flipX' ? 'x' : 'y');
    return { from: it, layer: it.layer, key: cellKey(ox + dx, oy + dy), value };
  });

  // nothing outside the selection may be in the way
  for (const m of moved) {
    if (map.has(m.layer, m.key) && !seen.has(m.layer + '\u0000' + m.key)) return { edits: [], members: selected, blocked: 'Something else is in the way of the turned selection.' };
  }
  const edits: TransformResult['edits'] = [];
  for (const it of items) edits.push({ layer: it.layer, key: it.key, value: undefined });
  for (const m of moved) edits.push({ layer: m.layer, key: m.key, value: m.value });
  return { edits, members: moved.map((m) => ({ layer: m.layer, key: m.key })) };
}
