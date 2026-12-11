/**
 * G4: pattern stamps. A stamp is a named clip (see clipboard.ts) kept in local storage for every map, placed again and again
 * with the Stamp tool. Pure: the storage is passed in.
 */
import type { DraftStore } from './autosave.js';
import { parseClip, type Clip } from '../clipboard.js';

export const STAMPS_KEY = 'amp.stamps';
export const STAMPS_MAX = 40;
export const STAMP_NAME_MAX = 40;
/** All stamps together, as JSON, are kept under this (local storage holds a few MB in all). */
export const STAMPS_MAX_CHARS = 1024 * 1024;

export interface Stamp { id: string; name: string; at: number; clip: Clip }

/** A tidy stamp name: trimmed, one line, at most STAMP_NAME_MAX chars; empty becomes "Stamp". */
export function stampName(name: unknown): string {
  const s = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, STAMP_NAME_MAX);
  return s || 'Stamp';
}

export function readStamps(store: DraftStore): Stamp[] {
  let raw: unknown;
  try { raw = JSON.parse(store.getItem(STAMPS_KEY) || '[]'); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const out: Stamp[] = [];
  for (const r of raw as Array<Partial<Stamp> | null>) {
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    const clip = parseClip(JSON.stringify(r.clip ?? null));
    if (!clip) continue;
    out.push({ id: r.id, name: stampName(r.name), at: typeof r.at === 'number' ? r.at : 0, clip });
  }
  return out.slice(0, STAMPS_MAX);
}

/** Write the list; false when it is too big or storage refused it (the list then lasts this session). */
export function writeStamps(store: DraftStore, list: readonly Stamp[]): boolean {
  const text = JSON.stringify(list.slice(0, STAMPS_MAX));
  if (text.length > STAMPS_MAX_CHARS) return false;
  try { store.setItem(STAMPS_KEY, text); return true; } catch { return false; }
}

/** A new list with the clip saved as a stamp at the front (the oldest drops past STAMPS_MAX). */
export function addStamp(list: readonly Stamp[], clip: Clip, name: string, now: number): Stamp[] {
  let id = 's' + now.toString(36);
  while (list.some((s) => s.id === id)) id += 'x';
  return [{ id, name: stampName(name), at: now, clip: JSON.parse(JSON.stringify(clip)) as Clip }, ...list].slice(0, STAMPS_MAX);
}

export const removeStamp = (list: readonly Stamp[], id: string): Stamp[] => list.filter((s) => s.id !== id);
export const renameStamp = (list: readonly Stamp[], id: string, name: string): Stamp[] => list.map((s) => (s.id === id ? { ...s, name: stampName(name) } : s));

/** "3 x 2 cells, 5 things" */
export function stampSize(s: Stamp): string {
  const n = s.clip.items.length;
  return s.clip.w + ' x ' + s.clip.h + ' cells, ' + n + (n === 1 ? ' thing' : ' things');
}
