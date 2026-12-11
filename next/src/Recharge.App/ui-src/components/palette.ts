/** Command palette (Ctrl+P or Ctrl+Shift+P): jump to any page or run an app action by typing a few letters.
 *  The ranking is DOM-free and tested; the overlay reuses the modal for its focus trap and Esc. */
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { modal } from './modal.js';

export interface Command {
  id: string;
  label: string;
  /** Group heading: Go to, Library, Actions… */
  group: string;
  icon?: string;
  keywords?: string;
  /** Shown on the right, e.g. a key hint. */
  hint?: string;
  run(): void;
}

/**
 * Score how well a query matches a command: 0 means no match. Every query letter must appear in order (in the label
 * or its keywords); a match at the start of the label or a word scores higher, and so do consecutive letters.
 */
export function scoreCommand(command: Pick<Command, 'label' | 'keywords' | 'group'>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const best = (text: string, weight: number): number => {
    const t = text.toLowerCase();
    if (!t) return 0;
    if (t.startsWith(q)) return 100 * weight + 50 - Math.min(t.length, 40);
    const at = t.indexOf(q);
    if (at >= 0) return (t[at - 1] === ' ' ? 80 : 60) * weight - Math.min(at, 20);
    // Keywords and groups only match whole substrings; scattered letters there are mostly noise.
    if (weight < 1) return 0;
    // In-order letters, with a bonus for each letter that follows the previous match or starts a word.
    let score = 0;
    let from = 0;
    let last = -2;
    for (const ch of q) {
      if (ch === ' ') continue;
      const i = t.indexOf(ch, from);
      if (i < 0) return 0;
      score += i === last + 1 ? 3 : i === 0 || t[i - 1] === ' ' ? 2 : 1;
      last = i;
      from = i + 1;
    }
    return score * weight;
  };
  return Math.max(best(command.label, 1), best(command.keywords || '', 0.6), best(command.group, 0.3));
}

/** Commands matching the query, best first; ties keep their listed order. */
export function rankCommands<T extends Pick<Command, 'label' | 'keywords' | 'group'>>(commands: T[], query: string, limit = 12): T[] {
  return commands
    .map((command, index) => ({ command, index, score: scoreCommand(command, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.command);
}

let open = false;

/** Opens the palette over the current page. */
export function openPalette(commands: Command[]): void {
  if (open || document.querySelector('.modal-overlay')) return;
  open = true;
  const input = h('input', { className: 'palette-input', attrs: { type: 'text', placeholder: 'Type a page or an action…', 'aria-label': 'Command', autocomplete: 'off', spellcheck: 'false' } }) as HTMLInputElement;
  const list = h('div', { className: 'palette-list', attrs: { role: 'listbox' } });
  const body = h('div', { className: 'palette' }, input, list);
  let shown: Command[] = [];
  let active = 0;
  let overlay: HTMLElement | null = null;

  const run = (command: Command | undefined): void => {
    if (!command) return;
    overlay?.querySelector<HTMLButtonElement>('.modal-head .icon-btn')?.click();
    window.setTimeout(() => command.run(), 0);
  };
  const paint = (): void => {
    // Recent copies only lead the empty list; a typed query ranks the originals.
    const pool = input.value.trim() ? commands.filter((c) => c.group !== 'Recent') : commands;
    shown = rankCommands(pool, input.value, 14);
    if (active >= shown.length) active = Math.max(0, shown.length - 1);
    list.replaceChildren();
    if (shown.length === 0) list.appendChild(h('div', { className: 'palette-empty', text: 'Nothing matches.' }));
    let group = '';
    shown.forEach((command, i) => {
      if (!input.value.trim() && command.group !== group) {
        group = command.group;
        list.appendChild(h('div', { className: 'palette-group', text: group }));
      }
      const row = h('button', { className: 'palette-row' + (i === active ? ' is-active' : ''), attrs: { type: 'button', role: 'option', 'aria-selected': i === active ? 'true' : 'false' } });
      row.appendChild(icon(command.icon || 'chevron-right', 18));
      row.appendChild(h('span', { className: 'palette-label', text: command.label }));
      if (input.value.trim()) row.appendChild(h('span', { className: 'palette-where', text: command.group }));
      if (command.hint) row.appendChild(h('kbd', { className: 'palette-hint', text: command.hint }));
      row.addEventListener('mousemove', () => { if (active !== i) { active = i; paint(); } });
      row.addEventListener('click', () => run(command));
      list.appendChild(row);
    });
    list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { active = 0; paint(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); active = Math.min(shown.length - 1, active + 1); paint(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); active = Math.max(0, active - 1); paint(); }
    else if (event.key === 'Enter') { event.preventDefault(); run(shown[active]); }
  });
  overlay = modal({ title: 'Go to…', body, actions: [], onClose: () => { open = false; } });
  overlay.classList.add('palette-overlay');
  overlay.querySelector('.modal-actions')?.remove();
  paint();
  window.setTimeout(() => input.focus(), 0);
}

export interface Shortcut { keys: string; what: string; where: string }

/** Every app-wide key, for the shortcut sheet (G12). Page-specific keys say where they work. */
export const SHORTCUTS: Shortcut[] = [
  { keys: 'Ctrl+P', what: 'Command palette: go to a page or run an action', where: 'Anywhere' },
  { keys: 'Ctrl+K or /', what: 'Search this page', where: 'Anywhere' },
  { keys: 'Alt+← / Alt+→', what: 'Back / forward', where: 'Anywhere' },
  { keys: 'Mouse back / forward', what: 'Back / forward', where: 'Anywhere' },
  { keys: 'Esc', what: 'Close a dialog, side panel or the install queue', where: 'Anywhere' },
  { keys: '1 – 6', what: 'Switch Library tabs', where: 'Library' },
  { keys: '?', what: 'This shortcut sheet (the Amplifier has its own)', where: 'Anywhere' },
];

export function openShortcutSheet(rows: Shortcut[] = SHORTCUTS): void {
  const table = h('table', { className: 'shortcut-table' });
  for (const s of rows) {
    const tr = h('tr');
    tr.append(h('td', {}, h('kbd', { text: s.keys })), h('td', { text: s.what }), h('td', { className: 'dim', text: s.where }));
    table.appendChild(tr);
  }
  modal({ title: 'Keyboard shortcuts', body: table });
}
