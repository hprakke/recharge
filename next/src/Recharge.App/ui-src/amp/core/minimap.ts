/**
 * A2: the minimap's maths. The whole map (its cell bounds, joined with what the camera shows) is fitted into a small
 * box; the camera's view becomes a rectangle in it, and a click in the box gives back the level point to centre on.
 * Pure: no DOM, level units are pixels of the level (32 per cell), y up; the box has y down.
 */
import { CELL } from './types.js';

export interface Bounds { x0: number; y0: number; x1: number; y1: number }
export interface MiniFit { scale: number; ox: number; oy: number; /** level bounds shown (level units) */ lx0: number; ly0: number; lx1: number; ly1: number }
export interface View { x: number; y: number; zoom: number; width: number; height: number }

/** The level rectangle a camera shows. */
export function viewRect(v: View): Bounds {
  const hw = v.width / 2 / v.zoom, hh = v.height / 2 / v.zoom;
  return { x0: v.x - hw, y0: v.y - hh, x1: v.x + hw, y1: v.y + hh };
}

/**
 * Fit the map's cell bounds (x1/y1 exclusive; null for an empty map) plus the camera's view into a w x h box with a
 * margin of pad pixels. The view is included so the camera box never falls outside the minimap.
 */
export function fitMinimap(cells: Bounds | null, view: View, w: number, h: number, pad = 4): MiniFit {
  const v = viewRect(view);
  let lx0 = v.x0, ly0 = v.y0, lx1 = v.x1, ly1 = v.y1;
  if (cells) {
    lx0 = Math.min(lx0, cells.x0 * CELL); ly0 = Math.min(ly0, cells.y0 * CELL);
    lx1 = Math.max(lx1, cells.x1 * CELL); ly1 = Math.max(ly1, cells.y1 * CELL);
  }
  const lw = Math.max(1, lx1 - lx0), lh = Math.max(1, ly1 - ly0);
  const scale = Math.min((w - pad * 2) / lw, (h - pad * 2) / lh);
  const ox = (w - lw * scale) / 2, oy = (h - lh * scale) / 2;
  return { scale, ox, oy, lx0, ly0, lx1, ly1 };
}

/** A level point to a minimap pixel (y down). */
export function toMini(f: MiniFit, x: number, y: number): [number, number] {
  return [f.ox + (x - f.lx0) * f.scale, f.oy + (f.ly1 - y) * f.scale];
}

/** A minimap pixel back to a level point. */
export function fromMini(f: MiniFit, mx: number, my: number): [number, number] {
  return [f.lx0 + (mx - f.ox) / f.scale, f.ly1 - (my - f.oy) / f.scale];
}

/** The camera's box in minimap pixels: x, y (top-left), w, h. */
export function cameraBox(f: MiniFit, view: View): { x: number; y: number; w: number; h: number } {
  const r = viewRect(view);
  const [ax, ay] = toMini(f, r.x0, r.y1), [bx, by] = toMini(f, r.x1, r.y0);
  return { x: ax, y: ay, w: bx - ax, h: by - ay };
}

/**
 * A5: the pixel size of a whole-map picture: the map's cells plus a margin, cellPx pixels a cell, shrunk so the longer side
 * stays within maxPx. Null for an empty map.
 */
export function exportSize(cells: Bounds | null, cellPx = CELL, maxPx = 4096, margin = 2): { width: number; height: number } | null {
  if (!cells) return null;
  const w = (cells.x1 - cells.x0 + margin * 2) * cellPx, h = (cells.y1 - cells.y0 + margin * 2) * cellPx;
  const k = Math.min(1, maxPx / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** A file name for an exported picture: the map's name made safe, plus what it shows. */
export function exportFileName(mapName: string, what: 'view' | 'map'): string {
  const base = mapName.trim().replace(/[^A-Za-z0-9 _-]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'map';
  return base + (what === 'view' ? '-view' : '') + '.png';
}
