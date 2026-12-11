/**
 * G7: the ghost of your best playtest run. A run is the player's position at every frame from the spawn; the quickest finish
 * of a course is kept (in memory, and by map folder in local storage) and drawn on the canvas, racing the next run frame
 * for frame. Pure: no DOM; the storage is passed in.
 */
import type { DraftStore } from '../core/autosave.js';

export const GHOST_PREFIX = 'amp.ghost.';
/** Runs longer than this many frames (5 minutes) are not kept. */
export const GHOST_MAX_FRAMES = 60 * 60 * 5;

export interface Ghost { course: string; frames: number; /** x, y pairs (level units), one per frame, flattened. */ pts: number[] }

/** Record one frame of a run (mutates `run`); stops growing past GHOST_MAX_FRAMES. */
export function recordFrame(run: number[], x: number, y: number): void {
  if (run.length / 2 >= GHOST_MAX_FRAMES) return;
  run.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
}

/** The ghost to keep after a finish: the new run when it is quicker (or the first, or for another course), else the old one. */
export function betterGhost(current: Ghost | null, course: string, frames: number, run: readonly number[]): Ghost | null {
  if (!course || !(frames > 0) || run.length < 2 || frames > GHOST_MAX_FRAMES) return current;
  if (current && current.course === course && current.frames <= frames) return current;
  return { course, frames, pts: run.slice() };
}

/** Where the ghost is at a frame (1 = the first recorded frame); it waits at its finish after that. Null if empty. */
export function ghostAt(g: Ghost | null, frame: number): { x: number; y: number } | null {
  if (!g || g.pts.length < 2) return null;
  const n = g.pts.length / 2;
  const i = Math.max(0, Math.min(n - 1, Math.floor(frame) - 1));
  return { x: g.pts[i * 2], y: g.pts[i * 2 + 1] };
}

const keyOf = (mapId: string): string => GHOST_PREFIX + mapId;

export function readGhost(store: DraftStore, mapId: string | null): Ghost | null {
  if (!mapId) return null;
  let raw: Partial<Ghost> | null;
  try { raw = JSON.parse(store.getItem(keyOf(mapId)) || 'null') as Partial<Ghost> | null; } catch { return null; }
  if (!raw || typeof raw.course !== 'string' || typeof raw.frames !== 'number' || !Array.isArray(raw.pts)) return null;
  const pts = raw.pts.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  if (pts.length < 2 || pts.length % 2) return null;
  return { course: raw.course, frames: raw.frames, pts };
}

export function writeGhost(store: DraftStore, mapId: string | null, g: Ghost | null): void {
  if (!mapId) return;
  try { if (g) store.setItem(keyOf(mapId), JSON.stringify(g)); else store.removeItem(keyOf(mapId)); } catch { /* storage full: the ghost lasts this session */ }
}

/** The map folder of an editor route ("#/amp/My%20Map?x" -> "My Map"); null for a new map or the demo. */
export function mapIdOfHash(hash: string): string | null {
  const m = /^#\/amp\/([^?]+)/.exec(hash || '');
  if (!m) return null;
  let id: string;
  try { id = decodeURIComponent(m[1]); } catch { return null; }
  return id === 'new' || id === 'demo' || id === 'demo-play' ? null : id;
}
