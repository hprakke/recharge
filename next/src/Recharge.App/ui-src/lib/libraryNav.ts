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
export const RECENT_MAX = 8;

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
