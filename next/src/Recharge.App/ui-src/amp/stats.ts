/**
 * A6 / A7: what is in a map, and what looks wrong with it. Pure (no DOM): the page shows the results in a panel.
 */
import type { AmpMap } from './core/map.js';
import { contentLayerOf } from './core/layers.js';
import { CELL, parseKey, type Cell } from './core/types.js';
import { toMapJson } from './model.js';
import { solidAt } from './content/blocks.js';
import { COURSE, courses, extraSpawns, gate } from './content/coursedata.js';
import { GROUP_KINDS, TRIGGERS, TRIGGER_KINDS } from './content/triggers.js';
import { MOVERS, norm as normMover, tilesOf } from './content/mover.js';

export interface MapStats {
  tiles: number; spikes: number; triggers: number; movers: number; objects: number;
  scenery: number; vines: number; moss: number; arrows: number; images: number; nodes: number;
  courses: number; layers: number;
  /** Cells wide x high of everything placed (0 for an empty map). */
  width: number; height: number;
  /** The saved file's size in bytes (UTF-8), estimated by writing it. */
  bytes: number;
}

/** Count one content layer across every editor layer. */
const total = (map: AmpMap, layer: string): number => map.total(layer);

/** UTF-8 length of a string without a TextEncoder. */
function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

export function mapStats(map: AmpMap): MapStats {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [id, data] of Object.entries(map.layers)) {
    if (id === COURSE) continue;
    for (const k of data.keys()) {
      const c = parseKey(k);
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
  }
  let bytes = 0;
  try { bytes = utf8Length(JSON.stringify(toMapJson(map))); } catch { bytes = 0; }
  return {
    tiles: total(map, 'blocks'), spikes: total(map, 'spikes'), triggers: total(map, TRIGGERS), movers: total(map, MOVERS),
    objects: total(map, 'objects'), scenery: total(map, 'deco'), vines: total(map, 'vines'), moss: total(map, 'moss'),
    arrows: total(map, 'arrows'), images: total(map, 'images'), nodes: total(map, 'nodes'),
    courses: courses(map).length, layers: map.layerDefs.length,
    width: x0 === Infinity ? 0 : x1 - x0 + 1, height: y0 === Infinity ? 0 : y1 - y0 + 1,
    bytes,
  };
}

/** "12.3 KB" */
export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

// ---- validation ----

export interface Issue {
  /** A stable id of the kind of problem (for tests and filtering). */
  code: 'no-spawn' | 'no-finish' | 'course-no-end' | 'course-no-start' | 'trigger-empty' | 'trigger-unreachable' | 'mover-overlap' | 'gate-overlap' | 'gate-buried' | 'end-unreachable';
  text: string;
  /** Where it is, to jump to (cell), when it has a place. */
  at?: Cell;
}

/** Trigger zones bigger than this many cells are not checked for being walled in (too costly, and never fully walled). */
const ZONE_CELL_CAP = 4096;

/** Every group name something other than a trigger belongs to. */
function usedGroups(map: AmpMap): Set<string> {
  const out = new Set<string>();
  for (const [id, data] of Object.entries(map.layers)) {
    if (contentLayerOf(id) === TRIGGERS) continue;
    for (const v of data.values()) {
      const g = v && typeof v === 'object' ? (v as { group?: unknown }).group : undefined;
      if (typeof g === 'string' && g) out.add(g);
    }
  }
  return out;
}

interface Zone { kind?: string; w?: number; h?: number; group?: string; text?: string; sound?: string }

/** Why a trigger does nothing, or null when it does something. */
function emptyReason(t: Zone, groups: Set<string>): string | null {
  const kind = t.kind && TRIGGER_KINDS[t.kind] ? t.kind : 'background';
  const label = TRIGGER_KINDS[kind].label;
  if (!(Number(t.w) > 0) || !(Number(t.h) > 0)) return label + ' zone has no size';
  if (GROUP_KINDS.has(kind)) {
    const g = typeof t.group === 'string' ? t.group.trim() : '';
    if (!g) return label + ' trigger names no group';
    if (!groups.has(g)) return label + ' trigger acts on group "' + g + '", which nothing belongs to';
  }
  if (kind === 'message' && !(typeof t.text === 'string' && t.text.trim())) return 'Message trigger has no text';
  if (kind === 'sfx' && !(typeof t.sound === 'string' && t.sound.trim())) return 'Sound effect trigger names no sound';
  return null;
}

/** Whether every cell a zone covers is solid ground (the player can never stand in it). */
function walledIn(map: AmpMap, cell: Cell, t: Zone): boolean {
  const w = Number(t.w) || 0, h = Number(t.h) || 0;
  const cx = cell.x * CELL + CELL / 2, cy = cell.y * CELL + CELL / 2;
  const x0 = Math.floor((cx - w / 2) / CELL), x1 = Math.ceil((cx + w / 2) / CELL) - 1;
  const y0 = Math.floor((cy - h / 2) / CELL), y1 = Math.ceil((cy + h / 2) / CELL) - 1;
  if (x1 < x0 || y1 < y0 || (x1 - x0 + 1) * (y1 - y0 + 1) > ZONE_CELL_CAP) return false;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!solidAt(map, x, y)) return false;
  return true;
}

export function validateMap(map: AmpMap): Issue[] {
  const out: Issue[] = [];
  const spawn = gate(map, 'spawn');
  if (!spawn) out.push({ code: 'no-spawn', text: 'No spawn point: place one with the Spawn tool (P).' });
  const list = courses(map);
  if (!list.some((c) => c.end)) out.push({ code: 'no-finish', text: 'No finish: place an end gate with the End gate tool (D).' });
  for (const c of list) {
    if (c.start && !c.end) out.push({ code: 'course-no-end', text: 'Course ' + c.n + ' has a start gate but no end gate.', at: c.start });
    if (c.end && !c.start) out.push({ code: 'course-no-start', text: 'Course ' + c.n + ' has an end gate but no start gate.', at: c.end });
  }
  const groups = usedGroups(map);
  for (const [id, data] of Object.entries(map.layers)) {
    if (contentLayerOf(id) !== TRIGGERS) continue;
    for (const [k, v] of data) {
      const t = (v && typeof v === 'object' ? v : {}) as Zone;
      const at = parseKey(k);
      const why = emptyReason(t, groups);
      if (why) out.push({ code: 'trigger-empty', text: why + ' (cell ' + at.x + ', ' + at.y + ').', at });
      else if (walledIn(map, at, t)) out.push({ code: 'trigger-unreachable', text: (TRIGGER_KINDS[t.kind ?? '']?.label ?? 'Trigger') + ' zone at cell ' + at.x + ', ' + at.y + ' is inside solid ground: the player can never reach it.', at });
    }
  }
  // movers of one layer whose platforms overlap where they start
  for (const [id, data] of Object.entries(map.layers)) {
    if (contentLayerOf(id) !== MOVERS) continue;
    const owner = new Map<string, string>();
    const reported = new Set<string>();
    for (const [k, v] of data) {
      const a = parseKey(k);
      for (const [dx, dy] of tilesOf(normMover(v))) {
        const cell = (a.x + dx) + ',' + (a.y + dy);
        const prev = owner.get(cell);
        if (prev !== undefined && prev !== k) {
          const pair = [prev, k].sort().join('|');
          if (!reported.has(pair)) {
            reported.add(pair);
            out.push({ code: 'mover-overlap', text: 'Moving platforms at cells ' + prev.replace(',', ', ') + ' and ' + k.replace(',', ', ') + ' overlap.', at: a });
          }
        } else owner.set(cell, k);
      }
    }
  }
  out.push(...gateIssues(map));
  return out;
}

// ---- G3: gates ----

/** Every gate of the map with a name ("Course 2 end gate"), in a stable order. */
function namedGates(map: AmpMap): Array<{ name: string; cell: Cell; part: 'spawn' | 'start' | 'end' | 'reset' }> {
  const out: Array<{ name: string; cell: Cell; part: 'spawn' | 'start' | 'end' | 'reset' }> = [];
  const spawn = gate(map, 'spawn');
  if (spawn) out.push({ name: 'Spawn', cell: spawn, part: 'spawn' });
  for (const s of extraSpawns(map)) out.push({ name: 'Spawn ' + s.i, cell: s.cell, part: 'spawn' });
  for (const c of courses(map)) {
    if (c.start) out.push({ name: 'Course ' + c.n + ' start gate', cell: c.start, part: 'start' });
    if (c.end) out.push({ name: 'Course ' + c.n + ' end gate', cell: c.end, part: 'end' });
    for (const r of c.resets) out.push({ name: 'Course ' + c.n + ' timer reset', cell: r.cell, part: 'reset' });
  }
  return out;
}

/** The cells a flood may cover around the map: everything placed and every gate, plus a margin. */
const REACH_MARGIN = 6;
/** Bigger maps are not flood-checked (too costly for a check that re-runs after edits). */
export const REACH_CELL_CAP = 250000;

/**
 * The open cells reachable from a cell by walking (4-neighbour) through cells that are not solid, inside the map's bounds
 * plus a margin. A rough check: it ignores how high the player jumps, so it only finds gates that are walled off entirely.
 * Null when the map is too big to check.
 */
export function reachableFrom(map: AmpMap, from: Cell): Set<string> | null {
  let x0 = from.x, y0 = from.y, x1 = from.x, y1 = from.y;
  for (const [id, data] of Object.entries(map.layers)) {
    if (id === COURSE) continue;
    for (const k of data.keys()) {
      const c = parseKey(k);
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
  }
  for (const g of namedGates(map)) { x0 = Math.min(x0, g.cell.x); x1 = Math.max(x1, g.cell.x); y0 = Math.min(y0, g.cell.y); y1 = Math.max(y1, g.cell.y); }
  x0 -= REACH_MARGIN; y0 -= REACH_MARGIN; x1 += REACH_MARGIN; y1 += REACH_MARGIN;
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > REACH_CELL_CAP) return null;
  const seen = new Set<string>();
  if (solidAt(map, from.x, from.y)) return seen;
  const stack: Array<[number, number]> = [[from.x, from.y]];
  seen.add(from.x + ',' + from.y);
  while (stack.length) {
    const [x, y] = stack.pop() as [number, number];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as Array<[number, number]>) {
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
      const k = nx + ',' + ny;
      if (seen.has(k) || solidAt(map, nx, ny)) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  return seen;
}

/** A gate's open cell: its own, or the one above when it stands in the ground; null when both are solid (buried). */
function openCellOf(map: AmpMap, c: Cell): Cell | null {
  if (!solidAt(map, c.x, c.y)) return c;
  if (!solidAt(map, c.x, c.y + 1)) return { x: c.x, y: c.y + 1 };
  return null;
}

/** Gates on the same cell, gates buried in solid ground, and end gates walled off from where the player starts. */
export function gateIssues(map: AmpMap): Issue[] {
  const out: Issue[] = [];
  const gates = namedGates(map);
  const byCell = new Map<string, typeof gates>();
  for (const g of gates) { const k = g.cell.x + ',' + g.cell.y; byCell.set(k, [...(byCell.get(k) ?? []), g]); }
  for (const list of byCell.values()) {
    if (list.length < 2) continue;
    const at = list[0].cell;
    out.push({ code: 'gate-overlap', text: list.map((g) => g.name).join(' and ') + ' are on the same cell (' + at.x + ', ' + at.y + ').', at });
  }
  for (const g of gates) {
    if (g.part === 'reset') continue;
    if (!openCellOf(map, g.cell)) out.push({ code: 'gate-buried', text: g.name + ' at cell ' + g.cell.x + ', ' + g.cell.y + ' is inside solid ground.', at: g.cell });
  }
  const start = gate(map, 'spawn') ?? gate(map, 'start');
  const from = start && openCellOf(map, start);
  if (!from) return out;
  const reach = reachableFrom(map, from);
  if (!reach) return out;
  for (const c of courses(map)) {
    if (!c.end) continue;
    const end = openCellOf(map, c.end);
    if (!end) continue;
    if (!reach.has(end.x + ',' + end.y)) out.push({ code: 'end-unreachable', text: 'Course ' + c.n + ' end gate is walled off: no open path leads there from the ' + (gate(map, 'spawn') ? 'spawn' : 'start gate') + '.', at: c.end });
  }
  return out;
}
