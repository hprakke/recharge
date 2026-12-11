/** How a page enters when the route changes (#31). DOM-free so it can be tested. */
import type { ParsedRoute } from './router.js';

/** none: no animation; up/down: slide in from that side and fade; fade: opacity only. */
export type EnterMotion = 'none' | 'up' | 'down' | 'fade';

/** Sidebar order, top to bottom: moving down the list slides the new page up from below, and back again. */
export const NAV_ORDER = ['home', 'library', 'amp', 'community', 'notebook', 'settings'];

/**
 * Pick the entry motion from the route left to the route opened.
 * A transform on the page would move its position:fixed children (the library item panel, the Amplifier editor) while
 * it runs, so those routes only fade or don't animate at all.
 */
export function enterMotion(from: ParsedRoute | null, to: ParsedRoute): EnterMotion {
  if (!from) return 'none';
  if (to.page === 'amp' || from.page === 'amp') return 'none';
  if (to.isPanel || from.isPanel) return 'fade';
  if (from.sidebar === to.sidebar) return from.name === to.name ? 'none' : 'fade';
  const a = NAV_ORDER.indexOf(from.sidebar);
  const b = NAV_ORDER.indexOf(to.sidebar);
  if (a < 0 || b < 0) return 'fade';
  return b > a ? 'up' : 'down';
}
