/** Icons-only navigation (#41): sidebar, page tabs and icon buttons show their glyph alone, for players who don't read
 *  English. Labels stay as tooltips and aria-labels, so screen readers and hover still name each control. Off by default. */

const KEY = 'recharge.nav.glyphs';

export function glyphNavEnabled(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setGlyphNav(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* just not remembered */ }
  applyGlyphNav();
}

/** Reflects the preference onto <html> so the stylesheet hides the labels. Safe to call before the body exists. */
export function applyGlyphNav(): void {
  const root = document.documentElement;
  if (root) root.classList.toggle('glyph-nav', glyphNavEnabled());
}
