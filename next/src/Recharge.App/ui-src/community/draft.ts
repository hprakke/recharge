/** S15: the new-thread draft, kept on this device until it's posted or discarded. DOM-free so the tests can import it. */

export interface ThreadDraft { title: string; body: string; category: string; saved: number }
export interface DraftStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export const DRAFT_KEY = 'recharge.forum.newThreadDraft';
/** Drafts older than this are dropped instead of restored. */
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function defaultStore(): DraftStore | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** The saved draft, or null when there is none, it is empty, damaged or too old. */
export function loadDraft(store: DraftStore | null = defaultStore(), now: number = Date.now()): ThreadDraft | null {
  if (!store) return null;
  try {
    const raw = JSON.parse(store.getItem(DRAFT_KEY) || 'null') as Partial<ThreadDraft> | null;
    if (!raw || typeof raw !== 'object') return null;
    const d: ThreadDraft = {
      title: typeof raw.title === 'string' ? raw.title : '', body: typeof raw.body === 'string' ? raw.body : '',
      category: typeof raw.category === 'string' ? raw.category : '', saved: typeof raw.saved === 'number' ? raw.saved : 0,
    };
    if (!d.title.trim() && !d.body.trim()) return null;
    if (now - d.saved > DRAFT_MAX_AGE_MS) { clearDraft(store); return null; }
    return d;
  } catch { return null; }
}

/** Save what's typed; an empty title and body clear the draft instead. */
export function saveDraft(d: { title: string; body: string; category: string }, store: DraftStore | null = defaultStore(), now: number = Date.now()): void {
  if (!store) return;
  if (!d.title.trim() && !d.body.trim()) { clearDraft(store); return; }
  try { store.setItem(DRAFT_KEY, JSON.stringify({ title: d.title, body: d.body, category: d.category, saved: now })); } catch { /* storage full or off */ }
}

export function clearDraft(store: DraftStore | null = defaultStore()): void {
  try { store?.removeItem(DRAFT_KEY); } catch { /* nothing to clear */ }
}
