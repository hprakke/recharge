/**
 * G4: the Stamp tool. Pick a stamp in the Stamps panel, then click to place it with its bottom-left at the pointer (one undo
 * step per click); keep clicking to place more. The pure part (`stampEdits`) is tested on its own.
 */
import { pasteEdits, type Clip } from '../clipboard.js';
import { CELL, cellKey, type Cell } from '../core/types.js';
import type { AmpMap } from '../core/map.js';
import { highlightCells } from '../render.js';
import type { Tool } from './types.js';

/** The edits that place a stamp at a cell (things that would land on a locked or hidden layer are left out). */
export function stampEdits(clip: Clip, at: Cell, map: Pick<AmpMap, 'layerDefs'>): Array<{ layer: string; key: string; value: unknown }> {
  const hidden = new Set(map.layerDefs.filter((l) => !l.visible).map((l) => l.id));
  return pasteEdits(clip, at.x, at.y, map).filter((e) => {
    const at = e.layer.indexOf('@');
    return !hidden.has(at < 0 ? 'main' : e.layer.slice(at + 1));
  });
}

/** The cells a stamp covers when placed at a cell (its footprint, drawn under the pointer). */
export function stampFootprint(clip: Clip, at: Cell): Cell[] {
  const seen = new Set<string>();
  const out: Cell[] = [];
  for (const it of clip.items) {
    const c = { x: at.x + it.dx, y: at.y + it.dy }, k = cellKey(c.x, c.y);
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return out;
}

export const stampTool: Tool = {
  id: 'stamp', label: 'Stamp', hotkey: 'W', cursor: 'copy',
  hint: 'Click to place the stamp picked in the Stamps panel (its bottom-left at the pointer). Save a selection as a stamp there.',
  down(api, p) {
    const clip = api.state.stamp;
    if (!clip) return;
    const edits = stampEdits(clip, p.cell, api.map);
    if (!edits.length) return;
    api.beginStroke();
    for (const e of edits) api.edit(e.layer, e.key, e.value);
    api.endStroke();
    api.redraw();
  },
  overlay(api, ctx, hover) {
    const clip = api.state.stamp;
    if (!hover) return;
    if (!clip) { highlightCells(ctx, api.camera, [hover]); return; }
    highlightCells(ctx, api.camera, stampFootprint(clip, hover), 'rgba(65,248,141,0.16)', 'rgba(65,248,141,0.6)');
    const [sx, sy] = api.camera.toScreen(hover.x * CELL, (hover.y + clip.h) * CELL);
    ctx.strokeStyle = 'rgba(65,248,141,0.9)';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(sx + 0.5, sy + 0.5, clip.w * CELL * api.camera.zoom - 1, clip.h * CELL * api.camera.zoom - 1);
    ctx.setLineDash([]);
  },
};
