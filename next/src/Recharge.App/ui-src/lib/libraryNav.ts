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
