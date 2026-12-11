/** K6: forum thread bookmarks, kept on this device. DOM-free so the tests can import it. */

export interface Bookmark { id: number; title: string; category: string; author: string; saved: number }
export interface BookmarkStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const BOOKMARKS_KEY = 'recharge.forum.bookmarks';
export const MAX_BOOKMARKS = 200;
const TITLE_CHARS = 200;

function defaultStore(): BookmarkStore | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Saved bookmarks, newest first. Damaged entries are skipped. */
export function loadBookmarks(store: BookmarkStore | null = defaultStore()): Bookmark[] {
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(BOOKMARKS_KEY) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    const seen = new Set<number>();
    const out: Bookmark[] = [];
    for (const v of raw) {
      const b = v as Partial<Bookmark> | null;
      if (!b || typeof b.id !== 'number' || !Number.isInteger(b.id) || b.id <= 0 || seen.has(b.id)) continue;
      seen.add(b.id);
      out.push({
        id: b.id, title: typeof b.title === 'string' ? b.title.slice(0, TITLE_CHARS) : '', category: typeof b.category === 'string' ? b.category : '',
        author: typeof b.author === 'string' ? b.author : '', saved: typeof b.saved === 'number' ? b.saved : 0,
      });
    }
    return out.sort((a, b) => b.saved - a.saved || b.id - a.id);
  } catch { return []; }
}

function write(list: Bookmark[], store: BookmarkStore | null): void {
  if (!store) return;
  try { store.setItem(BOOKMARKS_KEY, JSON.stringify(list)); } catch { /* storage full or off */ }
}

export function isBookmarked(id: number, store: BookmarkStore | null = defaultStore()): boolean {
  return loadBookmarks(store).some((b) => b.id === id);
}

/** Add or refresh a bookmark (title, category and author as they are now). The oldest drop off past MAX_BOOKMARKS. */
export function addBookmark(t: { id: number; title: string; category: string; author: string }, store: BookmarkStore | null = defaultStore(), now: number = Date.now()): Bookmark[] {
  const old = loadBookmarks(store).filter((b) => b.id !== t.id);
  const list = [{ id: t.id, title: t.title.slice(0, TITLE_CHARS), category: t.category, author: t.author, saved: now }, ...old].slice(0, MAX_BOOKMARKS);
  write(list, store);
  return list;
}

export function removeBookmark(id: number, store: BookmarkStore | null = defaultStore()): Bookmark[] {
  const list = loadBookmarks(store).filter((b) => b.id !== id);
  write(list, store);
  return list;
}

/** Bookmark the thread when it isn't, remove it when it is. True when it is bookmarked afterwards. */
export function toggleBookmark(t: { id: number; title: string; category: string; author: string }, store: BookmarkStore | null = defaultStore(), now: number = Date.now()): boolean {
  if (isBookmarked(t.id, store)) { removeBookmark(t.id, store); return false; }
  addBookmark(t, store, now);
  return true;
}

/** Bookmarks whose title, author or category holds the text (ignoring case). */
export function filterBookmarks(list: Bookmark[], query: string): Bookmark[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((b) => (b.title + ' ' + b.author + ' ' + b.category).toLowerCase().includes(q));
}
