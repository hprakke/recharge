/**
 * B9: local version history. Every save keeps a copy of the map file in local storage (newest first), so an earlier
 * state can be restored after a bad edit even across restarts. Local storage holds only a few MB in all, so the list is
 * capped three ways: at most VERSIONS_MAX saves per map, at most VERSIONS_BUDGET characters per map (the oldest saves go
 * first), and at most VERSION_MAPS maps (the map saved longest ago loses its history). A save that repeats the newest
 * copy is not stored twice. Pure: the storage is passed in.
 */
import type { DraftStore } from './autosave.js';

export const VERSIONS_PREFIX = 'amp.versions.';
export const VERSIONS_INDEX = 'amp.versions';
export const VERSIONS_MAX = 20;
/** Per map, as stringified JSON (UTF-16 chars). */
export const VERSIONS_BUDGET = 600 * 1024;
export const VERSION_MAPS = 4;

export interface Version {
  /** When it was saved (ms since epoch). */
  at: number;
  name: string;
  /** The map file as saved (toMapJson, stringified). */
  map: string;
}

export const versionsKey = (mapId: string): string => VERSIONS_PREFIX + mapId;

function parse(text: string | null): Version[] {
  if (!text) return [];
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Partial<Version> | null>)
    .filter((v): v is Version => !!v && typeof v.at === 'number' && typeof v.map === 'string')
    .map((v) => ({ at: v.at, name: typeof v.name === 'string' ? v.name : 'Untitled map', map: v.map }));
}

/** The saves kept for a map, newest first. */
export function readVersions(store: DraftStore, mapId: string): Version[] {
  try { return parse(store.getItem(versionsKey(mapId))); } catch { return []; }
}

/** The list trimmed to the caps: at most `max` entries and `budget` chars, newest kept. A single save over the budget is dropped. */
export function capVersions(list: Version[], max = VERSIONS_MAX, budget = VERSIONS_BUDGET): Version[] {
  const out: Version[] = [];
  let used = 2;
  for (const v of list) {
    if (out.length >= max) break;
    const size = JSON.stringify(v).length + 1;
    if (used + size > budget) continue;
    used += size;
    out.push(v);
  }
  return out;
}

function readIndex(store: DraftStore): string[] {
  try {
    const raw = JSON.parse(store.getItem(VERSIONS_INDEX) || '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

/**
 * Keep a save. Returns the stored list (newest first); unchanged when the save equals the newest copy. When the storage
 * is full, the oldest saves of this map are dropped one at a time until it fits (or none are left).
 */
export function pushVersion(store: DraftStore, mapId: string, v: Version): Version[] {
  const before = readVersions(store, mapId);
  if (before[0] && before[0].map === v.map) return before;
  let list = capVersions([v, ...before]);
  // the maps with history, most recently saved first; the ones past VERSION_MAPS lose theirs
  const index = [mapId, ...readIndex(store).filter((id) => id !== mapId)];
  for (const old of index.slice(VERSION_MAPS)) { try { store.removeItem(versionsKey(old)); } catch { /* ignore */ } }
  try { store.setItem(VERSIONS_INDEX, JSON.stringify(index.slice(0, VERSION_MAPS))); } catch { /* the index is a hint only */ }
  for (;;) {
    try {
      if (!list.length) { store.removeItem(versionsKey(mapId)); return []; }
      store.setItem(versionsKey(mapId), JSON.stringify(list));
      return list;
    } catch {
      list = list.slice(0, -1);
    }
  }
}

/** Move a map's history to another key (a map saved under a new folder). */
export function moveVersions(store: DraftStore, from: string, to: string): void {
  if (from === to) return;
  const list = readVersions(store, from);
  if (!list.length) return;
  try {
    store.setItem(versionsKey(to), JSON.stringify(capVersions([...list, ...readVersions(store, to)].sort((a, b) => b.at - a.at))));
    store.removeItem(versionsKey(from));
  } catch { /* keep it where it is */ }
}

export function clearVersions(store: DraftStore, mapId: string): void {
  try { store.removeItem(versionsKey(mapId)); } catch { /* ignore */ }
}
