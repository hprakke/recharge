// Which settings sections are folded open (#16: one settings page, each section a dropdown).
// Pure helpers so the rules are testable without the DOM.

export const FOLD_KEYS = ['game', 'appearance', 'updates', 'account', 'profile', 'about'] as const;
export type FoldKey = (typeof FOLD_KEYS)[number];

export const FOLD_STORE = 'recharge.settings.open';

const DEFAULT_OPEN: FoldKey[] = ['game'];

export function isFoldKey(value: unknown): value is FoldKey {
  return typeof value === 'string' && (FOLD_KEYS as readonly string[]).includes(value);
}

/** Parse the stored open set; anything unreadable falls back to the default (Game open). */
export function parseOpen(raw: string | null | undefined): FoldKey[] {
  if (!raw) return [...DEFAULT_OPEN];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [...DEFAULT_OPEN];
    const keys = list.filter(isFoldKey);
    return [...new Set(keys)];
  } catch {
    return [...DEFAULT_OPEN];
  }
}

/** The open set for a visit: the stored set, plus the section the route asked for (it opens and gets focus). */
export function openFor(stored: FoldKey[], wanted: string | undefined): { open: FoldKey[]; focus: FoldKey | null } {
  const focus = isFoldKey(wanted) ? wanted : null;
  const open = focus && !stored.includes(focus) ? [...stored, focus] : [...stored];
  return { open: FOLD_KEYS.filter((k) => open.includes(k)), focus };
}

export function toggleOpen(open: FoldKey[], key: FoldKey, on: boolean): FoldKey[] {
  const next = on ? (open.includes(key) ? open : [...open, key]) : open.filter((k) => k !== key);
  return FOLD_KEYS.filter((k) => next.includes(k));
}
