/**
 * G5: the whole map mirrored left-right, as a new map. Every placed thing moves to its mirrored cell about the middle of
 * the map's bounds, and is flipped where its content can be (spikes, scenery, images, trigger zones); multi-cell things
 * (moving platforms, arrows, moss) have their shape mirrored, and the course gates move with the rest. Objects the
 * Amplifier does not edit (kept as they came in the file) cannot be mirrored and stay where they are: they are counted.
 * Pure: no DOM; the source map is not changed.
 */
import { AmpMap } from './map.js';
import { contentLayerOf } from './layers.js';
import { CELL, cellKey, parseKey, type Cell, type Json } from './types.js';
import { contentOfLayer } from '../content/index.js';
import { COURSE } from '../content/coursedata.js';
import { MOVERS, norm as normMover, tilesOf, type PathPt } from '../content/mover.js';
import { ARROWS } from '../content/arrows.js';
import { MOSS, mossCentre, mossGridOf, mossGridOfKey, mossStoreCell } from '../content/moss.js';
import { OBJECTS } from '../content/objects.js';

export interface MirrorResult { map: AmpMap; /** Things not mirrored (objects of the file the Amplifier does not edit). */ kept: number }

const isCell = (v: unknown): v is Cell => !!v && typeof v === 'object' && Number.isFinite((v as Cell).x) && Number.isFinite((v as Cell).y);
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const flipPts = (pts: PathPt[]): PathPt[] => pts.map(([x, y]) => [-x + 0, y] as PathPt);

/** The x span (cells) of everything placed, gates included; null for an empty map. */
export function mapSpanX(map: AmpMap): { x0: number; x1: number } | null {
  let x0 = Infinity, x1 = -Infinity;
  for (const [id, data] of Object.entries(map.layers)) {
    for (const [k, v] of data) {
      const c = id === COURSE ? (isCell(v) ? v : null) : parseKey(k);
      if (!c || !Number.isFinite(c.x)) continue;
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x);
    }
  }
  return x0 === Infinity ? null : { x0, x1 };
}

/** The objects of the file the Amplifier did not write (they are saved back untouched). */
function foreignObjects(raw: Json | null): number {
  const groups = raw && Array.isArray(raw.groups) ? (raw.groups as Json[]) : [];
  let n = 0;
  for (const g of groups) if (g && Array.isArray(g.objects)) n += (g.objects as Json[]).filter((o) => !(o && o.amp === true)).length;
  return n;
}

export function mirrorMap(src: AmpMap, name = src.name + ' (mirrored)'): MirrorResult {
  const out = new AmpMap(name);
  out.description = src.description;
  out.layerDefs = clone(src.layerDefs);
  out.backdrop = src.backdrop;
  out.parallax = src.parallax;
  out.hiddenGroups = [...src.hiddenGroups];
  out.authors = [...src.authors];
  // the images' bytes go with the new map (written to its own assets/ folder on its first save)
  out.images = src.images.map((i) => ({ name: i.name, url: i.url, dirty: true }));
  out.raw = src.raw ? clone(src.raw) : null;
  const span = mapSpanX(src);
  const mx = (x: number): number => (span ? span.x0 + span.x1 - x : -x);

  for (const [id, data] of Object.entries(src.layers)) {
    const dest = out.layer(id);
    const content = contentLayerOf(id);
    for (const [key, raw] of data) {
      const v = clone(raw);
      if (id === COURSE) {
        dest.set(key, isCell(v) ? { ...v, x: mx(v.x) } : v);
        continue;
      }
      const c = parseKey(key);
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) { dest.set(key, v); continue; }
      if (content === MOSS) {
        // moss sits on its own 64-unit grid: mirror its middle and store it under the grid cell that lands in
        const g = mossGridOfKey(key), mid = mossCentre(g.gx, g.gy);
        const x = (span ? (span.x0 + span.x1 + 1) * CELL : 0) - mid.x;
        const ng = mossGridOf(Math.floor(x / CELL), Math.floor(mid.y / CELL));
        const at = mossStoreCell(ng.gx, ng.gy);
        dest.set(cellKey(at.x, at.y), v);
        continue;
      }
      let value: unknown = v;
      if (content === MOVERS) {
        const m = normMover(v);
        const o = { ...(v as Json) } as Json;
        o.dx = -m.dx + 0;
        if (Array.isArray(m.path)) o.path = flipPts(m.path);
        // a rectangle mirrors onto itself only when it is centred: spell out the tiles otherwise
        if ((m.tiles && m.tiles.length) || m.w % 2 === 0) o.tiles = flipPts(tilesOf(m));
        value = o;
      } else if (content === ARROWS) {
        const a = v as { cells?: unknown };
        value = Array.isArray(a?.cells) ? { ...(v as Json), cells: flipPts(a.cells as PathPt[]) } : v;
      } else if (content === OBJECTS) {
        const o = v as { trig?: { dx?: unknown } };
        value = o?.trig && typeof o.trig.dx === 'number' ? { ...(v as Json), trig: { ...o.trig, dx: -o.trig.dx + 0 } } : v;
      } else {
        const ct = contentOfLayer(id);
        if (ct?.flip) value = ct.flip(v, 'x');
      }
      dest.set(cellKey(mx(c.x), c.y), value);
    }
  }
  return { map: out, kept: foreignObjects(src.raw) };
}
