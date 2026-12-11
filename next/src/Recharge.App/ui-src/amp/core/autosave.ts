/**
 * A1: autosaved drafts. While a map has unsaved changes the page writes it to local storage every so often; a clean save,
 * or leaving on purpose, clears the draft. A draft still there when the same map opens again means the last session
 * ended without saving (a crash, a killed window), so the page offers it back. Pure: the storage is passed in.
 */

export const DRAFT_PREFIX = 'amp.draft.';
export const AUTOSAVE_MS = 30000;
/** Drafts older than this are dropped instead of offered (a week). */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
/** A map file larger than this is not autosaved (local storage holds a few MB in all). */
export const DRAFT_MAX_CHARS = 2 * 1024 * 1024;

export interface DraftStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Draft {
  /** The map folder it was opened from, or '' for a new map. */
  mapId: string;
  name: string;
  /** When it was written (ms since epoch). */
  at: number;
  /** The map file, as toMapJson wrote it, stringified. */
  map: string;
}

/** The storage key of a map's draft ('new' for a map that has no folder yet). */
export const draftKey = (mapId: string | null | undefined): string => DRAFT_PREFIX + (mapId ? mapId : 'new');

/** Write the draft; false if it is too big or the storage refused it (full, disabled). */
export function writeDraft(store: DraftStore, draft: Draft): boolean {
  if (draft.map.length > DRAFT_MAX_CHARS) return false;
  try {
    store.setItem(draftKey(draft.mapId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** The draft kept for a map, or null (none, unreadable, or older than maxAge - those are removed). */
export function readDraft(store: DraftStore, mapId: string | null | undefined, now: number, maxAge = DRAFT_MAX_AGE_MS): Draft | null {
  const key = draftKey(mapId);
  let raw: string | null;
  try { raw = store.getItem(key); } catch { return null; }
  if (!raw) return null;
  let d: Partial<Draft>;
  try { d = JSON.parse(raw) as Partial<Draft>; } catch { clearDraft(store, mapId); return null; }
  if (!d || typeof d.map !== 'string' || typeof d.at !== 'number' || now - d.at > maxAge) { clearDraft(store, mapId); return null; }
  return { mapId: typeof d.mapId === 'string' ? d.mapId : '', name: typeof d.name === 'string' ? d.name : 'Untitled map', at: d.at, map: d.map };
}

export function clearDraft(store: DraftStore, mapId: string | null | undefined): void {
  try { store.removeItem(draftKey(mapId)); } catch { /* storage unavailable: nothing to clear */ }
}

/** "2 minutes ago"-style text for the recover prompt. */
export function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const h = Math.round(m / 60);
  if (h < 48) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(h / 24);
  return d + ' days ago';
}
