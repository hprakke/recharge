/** Quicker Library navigation (#39): status filter, search hints across tabs, number-key tabs. DOM-free. */
import type { Item, Kind } from './library.js';

/** Which items a Library tab shows by install state. */
export type StatusFilter = 'any' | 'installed' | 'updates' | 'new';
export const STATUS_FILTERS: StatusFilter[] = ['any', 'installed', 'updates', 'new'];
export const STATUS_LABEL: Record<StatusFilter, string> = { any: 'Everything', installed: 'Installed', updates: 'Updates', new: 'Not installed' };

export function readStatus(value: string | undefined): StatusFilter {
  return (STATUS_FILTERS as string[]).includes(value || '') ? (value as StatusFilter) : 'any';
}

/** Installed counts updatable items too (they are installed); local-only items count as installed. */
export function matchesStatus(item: Item, status: StatusFilter): boolean {
  const have = item.status === 'installed' || item.status === 'update' || !!item.local;
  if (status === 'installed') return have;
  if (status === 'updates') return item.status === 'update';
  if (status === 'new') return !have;
  return true;
}

/** How many items fall under each status filter, for the chip counts. */
export function statusCounts(items: Item[]): Record<StatusFilter, number> {
  const out: Record<StatusFilter, number> = { any: 0, installed: 0, updates: 0, new: 0 };
  for (const item of items) for (const status of STATUS_FILTERS) if (matchesStatus(item, status)) out[status] += 1;
  return out;
}

export interface Elsewhere<G extends string> { group: G; count: number }

/**
 * When a search runs in one tab, how many matches each other tab holds (most first), so the Library can offer a jump.
 * groups maps tab id to its kinds; the 'all' tab (every kind) is never suggested.
 */
export function matchesElsewhere<G extends string>(
  items: Item[], current: G, groups: Record<G, Kind[]>, matches: (item: Item) => boolean
): Elsewhere<G>[] {
  const hits = items.filter(matches);
  const out: Elsewhere<G>[] = [];
  for (const group of Object.keys(groups) as G[]) {
    if (group === current || groups[group].length > 4) continue;
    const count = hits.filter((item) => groups[group].includes(item.kind)).length;
    if (count > 0) out.push({ group, count });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Number keys 1-9 pick the n-th tab, unless a modifier is held. Returns the tab or null. */
export function tabForKey<G>(key: string, tabs: G[], modifiers: { ctrl?: boolean; alt?: boolean; meta?: boolean } = {}): G | null {
  if (modifiers.ctrl || modifiers.alt || modifiers.meta) return null;
  if (!/^[1-9]$/.test(key)) return null;
  return tabs[Number(key) - 1] ?? null;
}

// ---- Library overnight: favourites, recents, layout prefs, filters, grid keys. Pure, plus thin localStorage wrappers. ----

/** The part of Storage these helpers use, so tests can pass a plain object. */
export interface StoreLike { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** window.localStorage, or null when it is unavailable (private mode, tests). */
export function safeStore(): StoreLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export const FAV_KEY = 'recharge:library:favourites';
export const RECENT_KEY = 'recharge:library:recent';
export const DENSITY_KEY = 'recharge:library:density';
export const LAYOUT_KEY = 'recharge:library:layout';
export const TAB_SORT_KEY = 'recharge:library:tabSorts';
export const RECENT_MAX = 10;

/** A stored JSON list of strings; anything unreadable is an empty list. */
export function readList(store: StoreLike | null, key: string): string[] {
  if (!store) return [];
  try {
    const value = JSON.parse(store.getItem(key) || '[]') as unknown;
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch { return []; }
}

export function writeList(store: StoreLike | null, key: string, list: string[]): void {
  if (!store) return;
  try { store.setItem(key, JSON.stringify(list)); } catch { /* just not remembered */ }
}

/** Adds the key when missing, removes it when present. */
export function toggleInList(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key];
}

/** Puts the key first (most recent), without duplicates, keeping at most max entries. */
export function pushRecent(list: string[], key: string, max = RECENT_MAX): string[] {
  return [key, ...list.filter((entry) => entry !== key)].slice(0, max);
}

/** Toggles one item's favourite mark in storage; returns whether it is now a favourite. */
export function toggleFavourite(key: string, store: StoreLike | null = safeStore()): boolean {
  const next = toggleInList(readList(store, FAV_KEY), key);
  writeList(store, FAV_KEY, next);
  return next.includes(key);
}

export function isFavourite(key: string, store: StoreLike | null = safeStore()): boolean {
  return readList(store, FAV_KEY).includes(key);
}

export type Density = 'comfortable' | 'compact';
export const DENSITIES: Density[] = ['comfortable', 'compact'];
export type Layout = 'grid' | 'list';
export const LAYOUTS: Layout[] = ['grid', 'list'];

/** One of the allowed values, or the first (the default) for anything else. */
export function readChoice<T extends string>(value: string | null | undefined, allowed: readonly T[]): T {
  return (allowed as readonly string[]).includes(value || '') ? (value as T) : allowed[0];
}

/** The sort remembered for each Library tab. */
export function readTabSorts(store: StoreLike | null): Record<string, string> {
  if (!store) return {};
  try {
    const value = JSON.parse(store.getItem(TAB_SORT_KEY) || '{}') as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Record<string, string> = {};
    for (const [tab, sort] of Object.entries(value as Record<string, unknown>)) if (typeof sort === 'string') out[tab] = sort;
    return out;
  } catch { return {}; }
}

/** The tab's remembered sort when it is still a valid one, else the fallback. */
export function sortForTab<S extends string>(sorts: Record<string, string>, tab: string, allowed: readonly S[], fallback: S): S {
  const sort = sorts[tab];
  return sort && (allowed as readonly string[]).includes(sort) ? (sort as S) : fallback;
}

/** Same name, ignoring case and surrounding spaces. An empty filter matches everything. */
export function matchesAuthor(item: Pick<Item, 'author'>, author: string): boolean {
  return !author || item.author.trim().toLowerCase() === author.trim().toLowerCase();
}

/** The #tags in a text, lower case, first seen first, no duplicates. A tag starts with a letter: "#1" is not one. */
export function extractTags(text: string): string[] {
  const out: string[] = [];
  const re = /(^|[^\w&#])#([a-z][\w-]{0,31})/gi;
  for (let match = re.exec(text); match; match = re.exec(text)) {
    const tag = match[2].toLowerCase().replace(/[-_]+$/, '');
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** An empty tag matches everything. */
export function hasTag(item: Pick<Item, 'description'>, tag: string): boolean {
  return !tag || extractTags(item.description).includes(tag.toLowerCase());
}

/** The most used tags across items (most items first, then A-Z), at most n. */
export function topTags(items: Array<Pick<Item, 'description'>>, n: number): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) for (const tag of extractTags(item.description)) counts.set(tag, (counts.get(tag) || 0) + 1);
  return Array.from(counts, ([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, n);
}

/** A random entry, avoiding the one picked last time when there is a choice. rand returns [0, 1). */
export function pickRandom<T>(items: T[], rand: () => number = Math.random, avoid?: T): T | null {
  const pool = items.length > 1 && avoid !== undefined ? items.filter((item) => item !== avoid) : items;
  if (pool.length === 0) return null;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

/**
 * Arrow-key movement in a grid of count cards laid out cols per row: the new index, or null when the key is not a
 * move or would leave the grid. Home/End jump to the first and last card.
 */
export function gridStep(index: number, count: number, cols: number, key: string): number | null {
  if (count <= 0 || index < 0) return null;
  const width = Math.max(1, cols);
  let next: number;
  switch (key) {
    case 'ArrowRight': next = index + 1; break;
    case 'ArrowLeft': next = index - 1; break;
    case 'ArrowDown': next = index + width; break;
    case 'ArrowUp': next = index - width; break;
    case 'Home': next = 0; break;
    case 'End': next = count - 1; break;
    default: return null;
  }
  if (next < 0 || next >= count) {
    // Down into a short last row lands on its last card.
    if (key === 'ArrowDown' && Math.floor(index / width) < Math.floor((count - 1) / width)) return count - 1;
    return null;
  }
  return next;
}

/** What the queue would do: install new items, update updatable ones, and which selected items can be removed. */
export interface QueuePlan<T> { install: T[]; update: T[]; remove: T[] }
export function queuePlan<T extends Pick<Item, 'status'>>(items: T[], can: (item: T) => { canInstall: boolean; canRemove: boolean }): QueuePlan<T> {
  const plan: QueuePlan<T> = { install: [], update: [], remove: [] };
  for (const item of items) {
    const allowed = can(item);
    if (allowed.canInstall) (item.status === 'update' ? plan.update : plan.install).push(item);
    if (allowed.canRemove) plan.remove.push(item);
  }
  return plan;
}

/** Other items by the same author (never the item itself, never local ones), newest first, at most n. */
export function moreByAuthor<T extends Pick<Item, 'kind' | 'id' | 'author' | 'local' | 'createdAt'>>(all: T[], item: Pick<Item, 'kind' | 'id' | 'author'>, n: number): T[] {
  if (!item.author) return [];
  const seen = new Set<string>();
  return all
    .filter((other) => !other.local && !(other.kind === item.kind && other.id === item.id) && matchesAuthor(other, item.author))
    .filter((other) => { const key = other.kind + ':' + other.id; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .slice(0, n);
}

// ---- Library round 2 (C1-C10): collections, played + rating, hidden items, update changes, modpack codes, J/K. ----

export const COLLECTIONS_KEY = 'recharge:library:collections';
export const PLAYED_KEY = 'recharge:library:played';
export const RATINGS_KEY = 'recharge:library:ratings';
export const HIDDEN_KEY = 'recharge:library:hidden';
export const COLLECTIONS_MAX = 50;
export const COLLECTION_NAME_MAX = 40;

/** A named list of item keys ("maps:abc"), in the order they were added. */
export interface Collection { name: string; keys: string[] }

/** Trimmed, inner spaces collapsed, at most 40 characters; '' when nothing is left. */
export function cleanCollectionName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, COLLECTION_NAME_MAX).trim();
}

const sameCollection = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The stored collections; anything unreadable is dropped, never thrown. */
export function readCollections(store: StoreLike | null): Collection[] {
  if (!store) return [];
  try {
    const value = JSON.parse(store.getItem(COLLECTIONS_KEY) || '[]') as unknown;
    if (!Array.isArray(value)) return [];
    const out: Collection[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const name = typeof row.name === 'string' ? cleanCollectionName(row.name) : '';
      if (!name || out.some((c) => sameCollection(c.name, name))) continue;
      const keys = Array.isArray(row.keys) ? row.keys.filter((k): k is string => typeof k === 'string') : [];
      out.push({ name, keys: Array.from(new Set(keys)) });
      if (out.length >= COLLECTIONS_MAX) break;
    }
    return out;
  } catch { return []; }
}

export function writeCollections(store: StoreLike | null, collections: Collection[]): void {
  if (!store) return;
  try { store.setItem(COLLECTIONS_KEY, JSON.stringify(collections)); } catch { /* just not remembered */ }
}

/** Adds the key to the named collection, creating it when new (names match ignoring case). Unchanged when the name is
 *  empty or a new collection would pass the limit. */
export function addToCollection(collections: Collection[], rawName: string, key: string): Collection[] {
  const name = cleanCollectionName(rawName);
  if (!name) return collections;
  const found = collections.find((c) => sameCollection(c.name, name));
  if (!found) return collections.length >= COLLECTIONS_MAX ? collections : [...collections, { name, keys: [key] }];
  if (found.keys.includes(key)) return collections;
  return collections.map((c) => (c === found ? { name: c.name, keys: [...c.keys, key] } : c));
}

/** Takes the key out of the named collection; the (possibly empty) collection stays. */
export function removeFromCollection(collections: Collection[], name: string, key: string): Collection[] {
  return collections.map((c) => (sameCollection(c.name, name) ? { name: c.name, keys: c.keys.filter((k) => k !== key) } : c));
}

export function deleteCollection(collections: Collection[], name: string): Collection[] {
  return collections.filter((c) => !sameCollection(c.name, name));
}

/** Names of the collections holding the key. */
export function collectionsOf(collections: Collection[], key: string): string[] {
  return collections.filter((c) => c.keys.includes(key)).map((c) => c.name);
}

/** The collection with this name in any case, or null. */
export function findCollection(collections: Collection[], name: string): Collection | null {
  return name ? collections.find((c) => sameCollection(c.name, name)) || null : null;
}

/** Personal 1-5 star ratings by item key. */
export function readRatings(store: StoreLike | null): Record<string, number> {
  if (!store) return {};
  try {
    const value = JSON.parse(store.getItem(RATINGS_KEY) || '{}') as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Record<string, number> = {};
    for (const [key, stars] of Object.entries(value as Record<string, unknown>)) {
      if (typeof stars === 'number' && Number.isInteger(stars) && stars >= 1 && stars <= 5) out[key] = stars;
    }
    return out;
  } catch { return {}; }
}

/** A new ratings record with the key set to 1-5 stars; 0 (or less) clears it. Fractions round, above 5 is 5. */
export function setRating(ratings: Record<string, number>, key: string, stars: number): Record<string, number> {
  const out = { ...ratings };
  const value = Math.min(5, Math.round(Number.isFinite(stars) ? stars : 0));
  if (value <= 0) delete out[key]; else out[key] = value;
  return out;
}

export function writeRatings(store: StoreLike | null, ratings: Record<string, number>): void {
  if (!store) return;
  try { store.setItem(RATINGS_KEY, JSON.stringify(ratings)); } catch { /* just not remembered */ }
}

/** Clicking the star that is already the rating clears it; any other star sets it. */
export function nextRating(current: number, clicked: number): number {
  return current === clicked ? 0 : clicked;
}

/** Items left after hiding the "not interested" ones, unless hidden ones are shown. */
export function withoutHidden<T extends Pick<Item, 'kind' | 'id'>>(items: T[], hidden: ReadonlySet<string>, showHidden: boolean): T[] {
  return showHidden || hidden.size === 0 ? items : items.filter((item) => !hidden.has(item.kind + ':' + item.id));
}

/** "3.4 MB" (one decimal), "820 KB" below a megabyte; '' for no size. */
export function formatSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1048576) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

/**
 * What an update brings, from what the hub row and the installed record already say: the version (or revision) step,
 * when the hub copy was published and its download size. Null when the item has no update.
 */
export function updateChangeRows(
  item: Pick<Item, 'kind' | 'version' | 'revision' | 'status' | 'installed' | 'updatedAt' | 'createdAt' | 'size'>,
  formatDate: (iso: string) => string,
): Array<{ label: string; value: string }> | null {
  if (item.status !== 'update' || !item.installed) return null;
  const rows: Array<{ label: string; value: string }> = [];
  const ref = item.installed;
  const rev = (r: number | null | undefined): number => (r === null || r === undefined ? 1 : r);
  const versionMoved = item.kind === 'mods' && !!item.version && ref.version !== item.version;
  if (versionMoved) rows.push({ label: 'Version', value: (ref.version || '?') + ' → ' + item.version });
  else if (rev(ref.revision) !== rev(item.revision)) rows.push({ label: 'Revision', value: rev(ref.revision) + ' → ' + rev(item.revision) });
  const when = formatDate(item.updatedAt || item.createdAt);
  if (when) rows.push({ label: 'Published', value: when });
  const size = formatSize(item.size);
  if (size) rows.push({ label: 'Download', value: size });
  return rows;
}

/** Whether a list is small enough to keep in localStorage (its quota is a few MB for the whole app). */
export const CACHE_MAX_CHARS = 1_500_000;
export function fitsCache(raw: string, max = CACHE_MAX_CHARS): boolean {
  return typeof raw === 'string' && raw.length <= max;
}

// Modpack share codes (C7): "RCP1:" + base64 of a JSON list of "mods:<id>" / "skins:<id>".
export const MODPACK_PREFIX = 'RCP1:';
export const MODPACK_MAX = 500;
const MODPACK_KINDS = ['mods', 'skins'];
function isPackKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.length > 200) return false;
  const at = key.indexOf(':');
  return at > 0 && at < key.length - 1 && MODPACK_KINDS.includes(key.slice(0, at));
}

function toBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(code: string): string {
  const binary = atob(code);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** The installed hub mods and skins as modpack keys (local-only items can't be shared), sorted, no duplicates. */
export function modpackKeys(items: Array<Pick<Item, 'kind' | 'id' | 'local'>>): string[] {
  const keys = items.filter((item) => !item.local && MODPACK_KINDS.includes(item.kind)).map((item) => item.kind + ':' + item.id);
  return Array.from(new Set(keys)).sort();
}

export function encodeModpack(keys: string[]): string {
  return MODPACK_PREFIX + toBase64(JSON.stringify(Array.from(new Set(keys.filter(isPackKey))).slice(0, MODPACK_MAX)));
}

/** The keys in a modpack code (spaces and line breaks ignored, the prefix optional), or an error to show. */
export function decodeModpack(code: string): { keys: string[] } | { error: string } {
  let body = code.replace(/\s+/g, '');
  if (body.toUpperCase().startsWith(MODPACK_PREFIX)) body = body.slice(MODPACK_PREFIX.length);
  if (!body) return { error: 'Paste a modpack code first.' };
  let value: unknown;
  try { value = JSON.parse(fromBase64(body)); } catch { return { error: 'That is not a modpack code.' }; }
  if (!Array.isArray(value)) return { error: 'That is not a modpack code.' };
  const keys = Array.from(new Set(value.filter(isPackKey))).slice(0, MODPACK_MAX);
  if (keys.length === 0) return { error: 'The code holds no mods or skins.' };
  return { keys };
}

/** What importing a modpack would do: install (or update) these, these are already there, these are not on the hub. */
export interface ModpackPlan<T> { install: T[]; have: T[]; missing: string[] }
export function planModpack<T extends Pick<Item, 'status'>>(keys: string[], lookup: (key: string) => T | null): ModpackPlan<T> {
  const plan: ModpackPlan<T> = { install: [], have: [], missing: [] };
  for (const key of keys) {
    const item = lookup(key);
    if (!item) plan.missing.push(key);
    else if (item.status === 'installed') plan.have.push(item);
    else plan.install.push(item);
  }
  return plan;
}

/** J (next) and K (previous) through a list of keys: the neighbour's key, or null at either end or when not listed. */
export function neighbourKey(keys: string[], current: string, key: string): string | null {
  const step = key === 'j' || key === 'J' ? 1 : key === 'k' || key === 'K' ? -1 : 0;
  if (!step) return null;
  const index = keys.indexOf(current);
  if (index < 0) return null;
  return keys[index + step] ?? null;
}

// ---- Library round 3 (J1, J8, J9, J10): compare, tag cloud, select all, author page. Pure. ----

/** One row of the side-by-side comparison (J1): the label, both values as text, and whether they are the same. */
export interface CompareRow { label: string; a: string; b: string; same: boolean }

type Comparable = Pick<Item, 'kind' | 'name' | 'author' | 'version' | 'size' | 'description' | 'updatedAt' | 'createdAt' | 'status' | 'local'>;

function dayOf(iso: string): string {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : '';
}

function statusText(item: Pick<Item, 'status' | 'local'>): string {
  if (item.status === 'update') return 'Update available';
  if (item.status === 'installed') return item.local ? 'Installed (only on this computer)' : 'Installed';
  return 'Not installed';
}

/** Kind, author, version, size, tags, dates and status of two items, side by side; '—' where a value is unknown. */
export function compareRows(a: Comparable, b: Comparable): CompareRow[] {
  const dash = (text: string): string => text || '—';
  const tags = (item: Comparable): string => extractTags(item.description).map((tag) => '#' + tag).join(' ');
  const rows: Array<[string, (item: Comparable) => string]> = [
    ['Kind', (item) => item.kind],
    ['Author', (item) => item.author],
    ['Version', (item) => item.version],
    ['Size', (item) => (item.size == null ? '' : formatSize(item.size))],
    ['Tags', tags],
    ['Uploaded', (item) => dayOf(item.createdAt)],
    ['Updated', (item) => dayOf(item.updatedAt)],
    ['Status', statusText],
  ];
  return rows.map(([label, read]) => {
    const left = dash(read(a));
    const right = dash(read(b));
    return { label, a: left, b: right, same: left.toLowerCase() === right.toLowerCase() };
  });
}

/** The tag cloud (J8): the n most used tags, A-Z, each with a weight 1-4 by how often it is used relative to the top tag. */
export interface CloudTag { tag: string; count: number; weight: 1 | 2 | 3 | 4 }
export function tagCloud(items: Array<Pick<Item, 'description'>>, n: number): CloudTag[] {
  const top = topTags(items, n);
  if (top.length === 0) return [];
  const max = top[0].count;
  const min = top[top.length - 1].count;
  return top
    .map((entry) => {
      const share = max === min ? 1 : (entry.count - min) / (max - min);
      const weight = (share >= 0.75 ? 4 : share >= 0.5 ? 3 : share >= 0.25 ? 2 : 1) as CloudTag['weight'];
      return { tag: entry.tag, count: entry.count, weight: max === min ? 2 : weight };
    })
    .sort((x, y) => x.tag.localeCompare(y.tag));
}

/** Select all shown (J9): the keys of the shown items that can be selected and aren't yet, in list order. */
export function selectableKeys<T>(items: T[], keyOf: (item: T) => string, canSelect: (item: T) => boolean, selected: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (canSelect(item) && !selected.has(key) && !out.includes(key)) out.push(key);
  }
  return out;
}

/** The author page (J10): how many items, per kind, installed, and the first and latest upload (days, '' when unknown). */
export interface AuthorProfile { author: string; total: number; byKind: Array<{ kind: Item['kind']; count: number }>; installed: number; first: string; latest: string }
export function authorProfile(items: Array<Pick<Item, 'kind' | 'id' | 'author' | 'status' | 'createdAt'>>, author: string): AuthorProfile {
  const mine = items.filter((item) => !!author && matchesAuthor(item, author));
  const seen = new Set<string>();
  const unique = mine.filter((item) => { const key = item.kind + ':' + item.id; if (seen.has(key)) return false; seen.add(key); return true; });
  const counts = new Map<Item['kind'], number>();
  for (const item of unique) counts.set(item.kind, (counts.get(item.kind) || 0) + 1);
  const days = unique.map((item) => dayOf(item.createdAt)).filter(Boolean).sort();
  return {
    author: unique[0]?.author || author.trim(),
    total: unique.length,
    byKind: Array.from(counts, ([kind, count]) => ({ kind, count })).sort((x, y) => y.count - x.count || x.kind.localeCompare(y.kind)),
    installed: unique.filter((item) => item.status === 'installed' || item.status === 'update').length,
    first: days[0] || '',
    latest: days[days.length - 1] || '',
  };
}
