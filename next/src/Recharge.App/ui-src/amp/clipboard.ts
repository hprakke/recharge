/**
 * A4 / A13: copy, cut, paste and duplicate of a selection. A clip is the selected things as offsets from the selection's
 * bottom-left cell, so it pastes anywhere and into any map. The page keeps one clip for the whole app (in memory and in
 * local storage, so it survives opening another map). Pure: no DOM, no editor.
 */
import type { AmpMap } from './core/map.js';
import { contentLayerOf, layerIdOf } from './core/layers.js';
import { cellKey, parseKey } from './core/types.js';
import { COURSE } from './content/coursedata.js';

export const CLIP_STORE_KEY = 'amp.clipboard';
export const CLIP_VERSION = 1;
/** A clip bigger than this (as JSON) is kept in memory only. */
export const CLIP_MAX_CHARS = 1024 * 1024;

export interface ClipItem { /** data layer id, e.g. "blocks" or "deco@front" */ l: string; dx: number; dy: number; v: unknown }
export interface Clip { v: number; w: number; h: number; items: ClipItem[] }

/**
 * The clip of a selection: every selected thing with its value, relative to the bottom-left of their bounds. Course
 * parts (gates, spawns) are not cell-keyed things and are left out; so is anything since erased. Null if nothing is left.
 */
export function copySelection(map: AmpMap, members: Array<{ layer: string; key: string }>): Clip | null {
  const seen = new Set<string>();
  const picked: Array<{ l: string; x: number; y: number; v: unknown }> = [];
  for (const m of members) {
    if (m.layer === COURSE || seen.has(m.layer + '\u0000' + m.key)) continue;
    seen.add(m.layer + '\u0000' + m.key);
    const v = map.get(m.layer, m.key);
    if (v === undefined) continue;
    const c = parseKey(m.key);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    picked.push({ l: m.layer, x: c.x, y: c.y, v: JSON.parse(JSON.stringify(v)) });
  }
  if (!picked.length) return null;
  const x0 = Math.min(...picked.map((p) => p.x)), y0 = Math.min(...picked.map((p) => p.y));
  const x1 = Math.max(...picked.map((p) => p.x)), y1 = Math.max(...picked.map((p) => p.y));
  return { v: CLIP_VERSION, w: x1 - x0 + 1, h: y1 - y0 + 1, items: picked.map((p) => ({ l: p.l, dx: p.x - x0, dy: p.y - y0, v: p.v })) };
}

/**
 * The edits that paste a clip with its bottom-left at cell (x, y). A thing whose editor layer the target map lacks goes
 * to the content type's main layer. Things that would land on a locked layer are skipped.
 */
export function pasteEdits(clip: Clip, x: number, y: number, map: Pick<AmpMap, 'layerDefs'>): Array<{ layer: string; key: string; value: unknown }> {
  const out: Array<{ layer: string; key: string; value: unknown }> = [];
  for (const it of clip.items) {
    const def = map.layerDefs.find((d) => d.id === layerIdOf(it.l));
    const layer = def ? it.l : contentLayerOf(it.l);
    const target = def ?? map.layerDefs.find((d) => d.id === 'main');
    if (target?.locked) continue;
    out.push({ layer, key: cellKey(x + it.dx, y + it.dy), value: JSON.parse(JSON.stringify(it.v)) });
  }
  return out;
}

/** Where a duplicate goes: just right of the original's bounds, same height (cells hold one thing per layer, so not on top). */
export function duplicateOffset(clip: Clip): { dx: number; dy: number } { return { dx: clip.w, dy: 0 }; }

/** The selection's bottom-left cell (where a clip copied from it sits). */
export function selectionOrigin(members: Array<{ layer: string; key: string }>): { x: number; y: number } | null {
  let x = Infinity, y = Infinity;
  for (const m of members) {
    if (m.layer === COURSE) continue;
    const c = parseKey(m.key);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    x = Math.min(x, c.x); y = Math.min(y, c.y);
  }
  return x === Infinity ? null : { x, y };
}

export function serializeClip(clip: Clip): string { return JSON.stringify(clip); }

/** Read a stored clip back; null for anything that is not one. */
export function parseClip(text: string | null | undefined): Clip | null {
  if (!text) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const c = raw as Partial<Clip> | null;
  if (!c || c.v !== CLIP_VERSION || !Array.isArray(c.items)) return null;
  const items = c.items.filter((i): i is ClipItem => !!i && typeof i.l === 'string' && i.l !== COURSE && Number.isInteger(i.dx) && Number.isInteger(i.dy) && i.v !== undefined);
  if (!items.length) return null;
  const w = Math.max(...items.map((i) => i.dx)) + 1, h = Math.max(...items.map((i) => i.dy)) + 1;
  return { v: CLIP_VERSION, w, h, items };
}
