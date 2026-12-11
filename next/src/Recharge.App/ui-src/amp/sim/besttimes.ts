/**
 * B7: playtest best times, per course of each map, kept in local storage. The sim counts fixed 60 Hz frames, so a time is
 * stored as frames (exact) and shown as seconds. A map with no folder yet (never saved) keeps its times under 'new'.
 * Pure: the storage is passed in.
 */
import type { DraftStore } from '../core/autosave.js';
import { courses } from '../content/coursedata.js';
import type { AmpMap } from '../core/map.js';

export const BEST_PREFIX = 'amp.best.';
export const FPS = 60;

export type BestTimes = Record<string, number>;

export const bestKey = (mapId: string | null | undefined): string => BEST_PREFIX + (mapId ? mapId : 'new');

export function readBest(store: DraftStore, mapId: string | null | undefined): BestTimes {
  let raw: unknown;
  try { raw = JSON.parse(store.getItem(bestKey(mapId)) || '{}'); } catch { return {}; }
  const out: BestTimes = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'number' && Number.isInteger(v) && v > 0) out[k] = v;
  }
  return out;
}

/** Record a finish (in frames) for a course; returns the best (after this run) and whether this run set it. */
export function recordFinish(store: DraftStore, mapId: string | null | undefined, course: string, frames: number): { best: number; improved: boolean; previous: number | null } {
  const all = readBest(store, mapId);
  const previous = all[course] ?? null;
  if (!Number.isInteger(frames) || frames <= 0) return { best: previous ?? 0, improved: false, previous };
  const improved = previous === null || frames < previous;
  if (improved) {
    all[course] = frames;
    try { store.setItem(bestKey(mapId), JSON.stringify(all)); } catch { /* this session only */ }
  }
  return { best: improved ? frames : (previous as number), improved, previous };
}

export function clearBest(store: DraftStore, mapId: string | null | undefined, course?: string): void {
  try {
    if (!course) { store.removeItem(bestKey(mapId)); return; }
    const all = readBest(store, mapId);
    delete all[course];
    if (Object.keys(all).length) store.setItem(bestKey(mapId), JSON.stringify(all)); else store.removeItem(bestKey(mapId));
  } catch { /* ignore */ }
}

/** Move a new map's times to its folder once saved (times already there win when better). */
export function moveBest(store: DraftStore, from: string | null | undefined, to: string): void {
  if (bestKey(from) === bestKey(to)) return;
  const a = readBest(store, from);
  if (!Object.keys(a).length) return;
  const b = readBest(store, to);
  for (const [k, v] of Object.entries(a)) if (b[k] === undefined || v < b[k]) b[k] = v;
  try { store.setItem(bestKey(to), JSON.stringify(b)); store.removeItem(bestKey(from)); } catch { /* ignore */ }
}

/** "12.35s", or "1:02.50" from a minute up. */
export function formatTime(frames: number): string {
  const s = Math.max(0, frames) / FPS;
  if (s < 60) return s.toFixed(2) + 's';
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return m + ':' + (rest < 10 ? '0' : '') + rest.toFixed(2);
}

/** The course a playtest run is timed for: the one whose end gate the sim uses (the first course with an end), as its id ('c1'...). */
export function timedCourse(map: AmpMap): string | null {
  const c = courses(map).filter((x) => x.end).sort((a, b) => a.n - b.n)[0];
  return c ? c.id : null;
}
