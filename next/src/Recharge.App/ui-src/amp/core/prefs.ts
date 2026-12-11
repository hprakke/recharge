/**
 * Editor view preferences and the recent-maps list, kept in local storage. Pure: the storage is passed in.
 *   A8  recent maps (newest first, opened or saved)
 *   A9  grid on/off and its opacity
 *   A10 zoom presets
 *   A12 which kinds of content are drawn (tiles / scenery / triggers / movers)
 *   A2  minimap on/off
 */
import type { DraftStore } from './autosave.js';
import { DEFAULT_SNAP, SNAP_STEPS } from './snap.js';

export const PREFS_KEY = 'amp.view';
export const RECENT_KEY = 'amp.recent';
export const RECENT_MAX = 8;

/** A12: the kinds of content that can be hidden, and the content layers each covers. */
export const VIEW_KINDS: Array<{ id: string; label: string; layers: string[] }> = [
  { id: 'tiles', label: 'Tiles', layers: ['blocks', 'spikes'] },
  { id: 'deco', label: 'Scenery', layers: ['deco', 'vines', 'moss', 'images', 'arrows'] },
  { id: 'triggers', label: 'Triggers', layers: ['triggers', 'nodes'] },
  { id: 'movers', label: 'Movers', layers: ['movers'] },
];

/** `snap` (B2): the snap step for off-grid values (0 off); `ghost` (B5): the brush ghost under the pointer; `notes` (B4): note pins shown;
 *  `safeColors` (G9): colour-blind safe overlay colours. */
export interface ViewPrefs { grid: boolean; gridAlpha: number; minimap: boolean; hidden: string[]; snap: number; ghost: boolean; notes: boolean; safeColors: boolean }
export const DEFAULT_PREFS = (): ViewPrefs => ({ grid: true, gridAlpha: 1, minimap: false, hidden: [], snap: DEFAULT_SNAP, ghost: true, notes: true, safeColors: false });

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export function readPrefs(store: DraftStore): ViewPrefs {
  const d = DEFAULT_PREFS();
  let raw: Partial<ViewPrefs> | null = null;
  try { raw = JSON.parse(store.getItem(PREFS_KEY) || 'null') as Partial<ViewPrefs> | null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object') return d;
  return {
    grid: typeof raw.grid === 'boolean' ? raw.grid : d.grid,
    gridAlpha: typeof raw.gridAlpha === 'number' && Number.isFinite(raw.gridAlpha) ? clamp01(raw.gridAlpha) : d.gridAlpha,
    minimap: typeof raw.minimap === 'boolean' ? raw.minimap : d.minimap,
    hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((k): k is string => typeof k === 'string' && VIEW_KINDS.some((v) => v.id === k)) : [],
    snap: SNAP_STEPS.includes(raw.snap as (typeof SNAP_STEPS)[number]) ? (raw.snap as number) : d.snap,
    ghost: typeof raw.ghost === 'boolean' ? raw.ghost : d.ghost,
    notes: typeof raw.notes === 'boolean' ? raw.notes : d.notes,
    safeColors: typeof raw.safeColors === 'boolean' ? raw.safeColors : d.safeColors,
  };
}

export function writePrefs(store: DraftStore, prefs: ViewPrefs): void {
  try { store.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage unavailable: the prefs last this session */ }
}

/** The content layers (plain ids, e.g. "blocks") hidden by a list of hidden kinds. */
export function hiddenLayers(hidden: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const k of VIEW_KINDS) if (hidden.includes(k.id)) for (const l of k.layers) out.add(l);
  return out;
}

/** Flip one kind in a hidden list (a new list). */
export function toggleKind(hidden: readonly string[], id: string): string[] {
  return hidden.includes(id) ? hidden.filter((k) => k !== id) : [...hidden, id];
}

// ---- A10: zoom presets ----

export const ZOOM_PRESETS: Array<{ id: string; label: string; zoom: number | null }> = [
  { id: 'fit', label: 'Fit map', zoom: null },
  { id: '100', label: '100%', zoom: 1 },
  { id: '200', label: '200%', zoom: 2 },
];

/** The zoom readout ("150%"). */
export const zoomText = (zoom: number): string => Math.round(zoom * 100) + '%';

// ---- A8: recent maps ----

export interface RecentMap { id: string; name: string; at: number }

/** Put a map at the head of the list (no repeats by id), keeping at most max. */
export function pushRecent(list: readonly RecentMap[], entry: RecentMap, max = RECENT_MAX): RecentMap[] {
  return [entry, ...list.filter((r) => r.id !== entry.id)].slice(0, max);
}

export function readRecent(store: DraftStore): RecentMap[] {
  let raw: unknown;
  try { raw = JSON.parse(store.getItem(RECENT_KEY) || '[]'); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is RecentMap => !!r && typeof r.id === 'string' && r.id.length > 0 && typeof r.name === 'string' && typeof r.at === 'number').slice(0, RECENT_MAX);
}

export function rememberRecent(store: DraftStore, entry: RecentMap): RecentMap[] {
  const next = pushRecent(readRecent(store), entry);
  try { store.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
}

/** Drop a map from the list (it was deleted or no longer opens). */
export function forgetRecent(store: DraftStore, id: string): RecentMap[] {
  const next = readRecent(store).filter((r) => r.id !== id);
  try { store.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
}
