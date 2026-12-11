/** Display preferences kept on this device: accent colour, UI scale, contrast, font and the page the app opens on.
 *  Reflected onto <html> as data attributes (and zoom) so the stylesheet does the rest. Event themes keep their own
 *  accent while they run. */

export type Accent = 'green' | 'blue' | 'magenta' | 'orange' | 'yellow';
export type FontChoice = 'pixel' | 'system';
export type StartPage = 'home' | 'library' | 'amp' | 'community' | 'last';

export interface DisplayPrefs {
  accent: Accent;
  scale: number;
  contrast: boolean;
  font: FontChoice;
  start: StartPage;
  /** Shorter, smaller sidebar entries (G7). */
  compactNav: boolean;
}

export const ACCENTS: Array<{ value: Accent; label: string; color: string }> = [
  { value: 'green', label: 'Green', color: '#41f88d' },
  { value: 'blue', label: 'Blue', color: '#4aa8ff' },
  { value: 'magenta', label: 'Magenta', color: '#dc72ec' },
  { value: 'orange', label: 'Orange', color: '#ff9f43' },
  { value: 'yellow', label: 'Yellow', color: '#ffd166' },
];
export const SCALES = [90, 100, 110, 125];
export const START_PAGES: Array<{ value: StartPage; label: string; hash: string }> = [
  { value: 'home', label: 'Home', hash: '#/home' },
  { value: 'library', label: 'Library', hash: '#/library' },
  { value: 'amp', label: 'Amplifier', hash: '#/amp/new' },
  { value: 'community', label: 'Community', hash: '#/community' },
  { value: 'last', label: 'Where I left off', hash: '' },
];

export const DEFAULT_DISPLAY: DisplayPrefs = { accent: 'green', scale: 100, contrast: false, font: 'pixel', start: 'home', compactNav: false };

const KEY = 'recharge.display';
const LAST_KEY = 'recharge.lastRoute';

interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

function store(): Store | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Parses saved prefs, dropping anything unknown back to its default. */
export function parseDisplay(text: string | null): DisplayPrefs {
  let raw: Record<string, unknown> = {};
  try { const parsed = JSON.parse(text || '{}'); if (parsed && typeof parsed === 'object') raw = parsed; } catch { /* defaults */ }
  const accent = ACCENTS.some((a) => a.value === raw.accent) ? (raw.accent as Accent) : DEFAULT_DISPLAY.accent;
  const scale = SCALES.includes(Number(raw.scale)) ? Number(raw.scale) : DEFAULT_DISPLAY.scale;
  const font: FontChoice = raw.font === 'system' ? 'system' : 'pixel';
  const start = START_PAGES.some((p) => p.value === raw.start) ? (raw.start as StartPage) : DEFAULT_DISPLAY.start;
  return { accent, scale, contrast: raw.contrast === true, font, start, compactNav: raw.compactNav === true };
}

export function displayPrefs(from: Store | null = store()): DisplayPrefs {
  return parseDisplay(from ? from.getItem(KEY) : null);
}

export function saveDisplay(change: Partial<DisplayPrefs>, to: Store | null = store()): DisplayPrefs {
  const next = parseDisplay(JSON.stringify({ ...displayPrefs(to), ...change }));
  try { to?.setItem(KEY, JSON.stringify(next)); } catch { /* just not remembered */ }
  applyDisplay(next);
  return next;
}

interface RootLike { dataset: Record<string, string | undefined>; style: { setProperty(name: string, value: string): void; removeProperty(name: string): void } }

/** Writes the prefs onto the root element. */
export function applyDisplay(prefs: DisplayPrefs = displayPrefs(), root: RootLike | null = typeof document === 'undefined' ? null : (document.documentElement as unknown as RootLike)): void {
  if (!root) return;
  if (prefs.accent === 'green') delete root.dataset.accent; else root.dataset.accent = prefs.accent;
  if (prefs.contrast) root.dataset.contrast = 'high'; else delete root.dataset.contrast;
  if (prefs.font === 'system') root.dataset.font = 'system'; else delete root.dataset.font;
  if (prefs.compactNav) root.dataset.nav = 'compact'; else delete root.dataset.nav;
  if (prefs.scale === 100) root.style.removeProperty('zoom'); else root.style.setProperty('zoom', String(prefs.scale / 100));
}

/** The hash to open when the app starts with none. Amplifier and panels are never restored as "last". */
export function startHash(prefs: DisplayPrefs = displayPrefs(), from: Store | null = store()): string {
  if (prefs.start === 'last') {
    const last = from ? from.getItem(LAST_KEY) : null;
    return last && last.startsWith('#/') && !last.startsWith('#/amp') && !last.includes('/item/') ? last : '#/home';
  }
  return START_PAGES.find((p) => p.value === prefs.start)?.hash || '#/home';
}

export function rememberRoute(hash: string, to: Store | null = store()): void {
  try { to?.setItem(LAST_KEY, hash); } catch { /* ignore */ }
}
