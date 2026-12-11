/**
 * Round 3 shell extras: palette recents (N2), menu arrow keys (N3), page zoom keys (N4), the bug report helper (N5)
 * and the generated shortcut sheet rows (N6). Pure helpers are exported and tested; the DOM bits are small.
 */
import { h } from './dom.js';
import { modal } from './components/modal.js';
import { toast } from './components/toast.js';
import { SCALES, displayPrefs, saveDisplay } from './settings/display.js';
import type { Command, Shortcut } from './components/palette.js';

// --- N2: recent commands -------------------------------------------------------------------------------------------

export const RECENT_KEY = 'recharge.palette.recent';
export const RECENT_MAX = 5;

/** Puts `id` first, drops its older copy, keeps at most `max`. */
export function pushRecent(ids: string[], id: string, max = RECENT_MAX): string[] {
  return [id, ...ids.filter((x) => x !== id)].slice(0, max);
}

/** Parses the stored list; anything malformed is an empty list. */
export function parseRecent(text: string | null): string[] {
  try {
    const v = JSON.parse(text || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch { return []; }
}

/** Copies of the recently run commands (group "Recent", newest first) ahead of the full list. Unknown ids are skipped. */
export function withRecent<T extends Pick<Command, 'id' | 'group'>>(commands: T[], ids: string[]): T[] {
  const recent: T[] = [];
  for (const id of ids) {
    const c = commands.find((x) => x.id === id);
    if (c) recent.push({ ...c, group: 'Recent' });
  }
  return [...recent, ...commands];
}

export function recentIds(): string[] {
  try { return parseRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; }
}

export function rememberCommand(id: string): void {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(recentIds(), id))); } catch { /* not remembered */ }
}

// --- N3: menu keys -------------------------------------------------------------------------------------------------

/** The item index a menu key moves to (wrapping), or -1 when the key isn't a menu key. */
export function menuStep(index: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return (index + 1 + count) % count;
  if (key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}

/** Arrow / Home / End move focus between a menu's items. */
export function menuKeys(menu: HTMLElement, itemSelector: string): void {
  menu.addEventListener('keydown', (event) => {
    const items = [...menu.querySelectorAll<HTMLElement>(itemSelector)];
    const next = menuStep(items.indexOf(document.activeElement as HTMLElement), items.length, event.key);
    if (next < 0) return;
    event.preventDefault();
    items[next].focus();
  });
}

// --- N4: page zoom -------------------------------------------------------------------------------------------------

/** The next display scale: dir 0 resets to 100, ±1 steps through SCALES and stops at the ends. */
export function stepScale(current: number, dir: -1 | 0 | 1, scales: number[] = SCALES): number {
  if (dir === 0) return 100;
  const sorted = [...scales].sort((a, b) => a - b);
  if (dir > 0) return sorted.find((s) => s > current) ?? sorted[sorted.length - 1];
  return [...sorted].reverse().find((s) => s < current) ?? sorted[0];
}

/** Which zoom a key event asks for (Ctrl+= / Ctrl++ / Ctrl+- / Ctrl+0), or null. */
export function zoomDir(event: { ctrlKey: boolean; metaKey?: boolean; altKey?: boolean; key: string }): -1 | 0 | 1 | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (event.key === '=' || event.key === '+') return 1;
  if (event.key === '-' || event.key === '_') return -1;
  if (event.key === '0') return 0;
  return null;
}

function initZoomKeys(): void {
  window.addEventListener('keydown', (event) => {
    const dir = zoomDir(event);
    if (dir === null || document.querySelector('.amp-root')) return;
    event.preventDefault();
    const now = displayPrefs().scale;
    const next = stepScale(now, dir);
    if (next === now) return;
    saveDisplay({ scale: next });
    toast('Zoom ' + next + '%', 'info');
  });
}

// --- N5: report a bug ----------------------------------------------------------------------------------------------

export interface BugFields { what: string; steps: string; expected: string }

/** The bug report text: what the user wrote (blank parts say so), then the diagnostics report. */
export function bugReportText(fields: BugFields, diagnostics: string): string {
  const part = (title: string, text: string): string => '## ' + title + '\n' + (text.trim() || '(not filled in)') + '\n';
  return [
    part('What happened', fields.what),
    part('Steps to make it happen', fields.steps),
    part('What I expected', fields.expected),
    '## Diagnostics\n```\n' + diagnostics.trim() + '\n```\n',
  ].join('\n');
}

export async function openBugReport(gather: () => Promise<string>): Promise<void> {
  const area = (label: string, placeholder: string): HTMLTextAreaElement =>
    h('textarea', { className: 'bug-field', attrs: { rows: '3', placeholder, 'aria-label': label } }) as HTMLTextAreaElement;
  const what = area('What happened', 'What went wrong?');
  const steps = area('Steps', '1. Open… 2. Click… 3. …');
  const expected = area('Expected', 'What should have happened?');
  const body = h('div', { className: 'bug-report' },
    h('label', { text: 'What happened' }), what,
    h('label', { text: 'Steps to make it happen' }), steps,
    h('label', { text: 'What I expected' }), expected,
    h('p', { className: 'dim', text: 'Copy adds a diagnostics report (versions, loader status, recent errors; no account details). Paste it in the Recharge community or a GitHub issue.' }));
  modal({
    title: 'Report a bug',
    body,
    actions: [
      {
        label: 'Copy report', kind: 'primary', onClick: () => {
          void gather().then((diag) => navigator.clipboard?.writeText(bugReportText({ what: what.value, steps: steps.value, expected: expected.value }, diag)))
            .then(() => toast('Bug report copied', 'success'), () => toast('Could not copy', 'error'));
          return false;
        },
      },
      { label: 'Close' },
    ],
  });
  window.setTimeout(() => what.focus(), 0);
}

// --- N6: shortcut sheet rows ---------------------------------------------------------------------------------------

/** Keys added in rounds 2-3, on top of the app-wide list. In-game keys are the defaults (Recharge/Mods/recharge.multiplayer/keys.txt can change them). */
export const MORE_SHORTCUTS: Shortcut[] = [
  { keys: 'Ctrl+= / Ctrl+- / Ctrl+0', what: 'Zoom in / out / reset', where: 'Anywhere' },
  { keys: 'J / K', what: 'Next / previous item', where: 'Library detail panel' },
  { keys: 'Q / N', what: 'Measure / note tool', where: 'Amplifier' },
  { keys: 'Ctrl+Shift+A', what: 'Select similar', where: 'Amplifier' },
  { keys: 'Tab', what: 'Player list', where: 'In game (multiplayer)' },
  { keys: 'B + 1–8', what: 'Emote', where: 'In game (multiplayer)' },
  { keys: 'V / Shift+V', what: 'Spectate next / previous player', where: 'In game (multiplayer)' },
  { keys: 'Y / N', what: 'Ready check: ready / not ready', where: 'In game (multiplayer)' },
  { keys: 'Alt + 1–8', what: 'Quick chat phrase', where: 'In game (multiplayer)' },
  { keys: 'F1', what: 'Name tags: fade / always / hidden', where: 'In game (multiplayer)' },
  { keys: 'F2 / F3', what: 'Course bests table / input display', where: 'In game' },
  { keys: 'F5 / F9', what: 'Practice save / load (single player)', where: 'In game' },
];

/** The sheet rows: fixed shortcuts, then every palette command that carries a key hint (no duplicates by keys). */
export function shortcutRows(base: Shortcut[], commands: Array<Pick<Command, 'label' | 'hint'>>): Shortcut[] {
  const rows = [...base];
  for (const c of commands) {
    if (c.hint && !rows.some((r) => r.keys === c.hint)) rows.push({ keys: c.hint, what: c.label, where: 'Anywhere' });
  }
  return rows;
}

export function initShellRound3(): void {
  initZoomKeys();
}
