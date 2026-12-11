import { go } from '../navigation.js';
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { pageTemplate } from '../components/page.js';
import { button } from '../components/button.js';
import type { PageModule } from '../router.js';
import { gameSection } from '../settings/game.js';
import { appearanceSection } from '../settings/appearance.js';
import { updatesSection } from '../settings/updates.js';
import { accountSection } from '../settings/account.js';
import { aboutSection } from '../settings/about.js';
import { profileSection } from '../profile/editor.js';
import type { Section as Built } from '../settings/ui.js';
import { queryWords, rowMatches } from '../settings/prefsTools.js';
import { FOLD_STORE, openFor, parseOpen, toggleOpen, type FoldKey } from '../settings/folds.js';

// #16: one settings page. Every section is a dropdown that builds itself the first time it opens; the open set is
// remembered. The profile editor is a full editor with its own shortcuts and leave-guard, so it keeps its own page
// (#/settings/profile) and its dropdown links there.

interface Fold { key: FoldKey; label: string; icon: string; hint: string; build: () => Built }

const FOLDS: Fold[] = [
  { key: 'game', label: 'Game', icon: 'gamepad', hint: 'IGTAP location, loader and multiplayer looks', build: gameSection },
  { key: 'appearance', label: 'Appearance', icon: 'image', hint: 'Theme, background and navigation', build: appearanceSection },
  { key: 'updates', label: 'Updates', icon: 'download', hint: 'Channel and update checks', build: updatesSection },
  { key: 'account', label: 'Account', icon: 'user', hint: 'Your Recharge hub account', build: accountSection },
  { key: 'profile', label: 'Profile', icon: 'sparkles', hint: 'Banner, frame, name style and ornaments', build: profileLink },
  { key: 'about', label: 'About', icon: 'info', hint: 'Version and credits', build: aboutSection },
];

function profileLink(): Built {
  const node = h('div', { className: 'settings-fold-link' });
  node.appendChild(h('p', { className: 'setting-hint', text: 'Your profile has its own editor with a live preview.' }));
  node.appendChild(button('Open profile editor', { kind: 'primary', icon: 'sparkles', onClick: () => go('#/settings/profile') }));
  return { node };
}

function readStore(): string | null {
  try { return localStorage.getItem(FOLD_STORE); } catch { return null; }
}
function writeStore(open: FoldKey[]): void {
  try { localStorage.setItem(FOLD_STORE, JSON.stringify(open)); } catch { /* private mode: the open set just isn't remembered */ }
}

let built: Built[] = [];
/** Each fold's box and opener, for the settings search (G4). */
let mounted: Array<{ fold: Fold; box: HTMLElement; body: HTMLElement; set: (on: boolean) => void; wasOpen: () => boolean }> = [];
let emptyNote: HTMLElement | null = null;
let searching = false;

function disposeAll(): void {
  for (const b of built) b.dispose?.();
  built = [];
  mounted = [];
  emptyNote = null;
  searching = false;
}

export const settingsPage: PageModule = {
  title: 'Settings',
  mount(el, route): void {
    const wanted = route.query.section || route.params.section;

    if (wanted === 'profile') {
      const page = pageTemplate({
        title: 'Profile',
        subtitle: 'Edit how others see you.',
        actions: [button('All settings', { kind: 'secondary', icon: 'chevron-left', onClick: () => go('#/settings') })],
      });
      const editor = profileSection();
      built.push(editor);
      page.content.appendChild(editor.node);
      el.appendChild(page);
      return;
    }

    let { open, focus } = openFor(parseOpen(readStore()), wanted);
    const page = pageTemplate({ title: 'Settings', subtitle: 'Tune Recharge to your setup.' });
    const list = h('div', { className: 'settings-folds' });

    for (const fold of FOLDS) {
      const box = h('section', { className: 'settings-fold', attrs: { 'data-fold': fold.key } });
      const head = h('button', { className: 'settings-fold-head', attrs: { type: 'button', 'aria-expanded': 'false' } });
      head.appendChild(icon(fold.icon, 22));
      const copy = h('span', { className: 'settings-fold-copy' });
      copy.appendChild(h('span', { className: 'settings-fold-label', text: fold.label }));
      copy.appendChild(h('span', { className: 'settings-fold-hint', text: fold.hint }));
      head.appendChild(copy);
      const chevron = icon('chevron-down', 20);
      chevron.classList.add('settings-fold-chevron');
      head.appendChild(chevron);
      const body = h('div', { className: 'settings-fold-body', hidden: true });
      let ready = false;

      const set = (on: boolean): void => {
        if (on && !ready) {
          const part = fold.build();
          built.push(part);
          body.appendChild(part.node);
          ready = true;
        }
        body.hidden = !on;
        box.classList.toggle('is-open', on);
        head.setAttribute('aria-expanded', on ? 'true' : 'false');
      };
      head.addEventListener('click', () => {
        const on = head.getAttribute('aria-expanded') !== 'true';
        set(on);
        open = toggleOpen(open, fold.key, on);
        writeStore(open);
      });
      if (open.includes(fold.key)) set(true);
      mounted.push({ fold, box, body, set, wasOpen: () => open.includes(fold.key) });
      box.append(head, body);
      list.appendChild(box);
      if (focus === fold.key) {
        const target = box;
        requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
      }
    }
    focus = null;
    emptyNote = h('p', { className: 'settings-search-empty', hidden: true });
    page.content.appendChild(emptyNote);
    page.content.appendChild(list);
    el.appendChild(page);
  },
  unmount(): void {
    disposeAll();
  },
  /** The topbar search finds settings: matching rows stay, their sections open, everything else hides. */
  filter(query: string): void {
    const words = queryWords(query);
    if (words.length === 0 && !searching) return;
    searching = words.length > 0;
    let hits = 0;
    for (const m of mounted) {
      if (!searching) {
        m.box.classList.remove('is-filtered');
        for (const r of Array.from(m.body.querySelectorAll<HTMLElement>('.setting-row, .settings-panel'))) r.classList.remove('is-filtered');
        m.set(m.wasOpen());
        continue;
      }
      m.set(true);
      const whole = rowMatches(m.fold.label + ' ' + m.fold.hint, words);
      let found = 0;
      for (const p of Array.from(m.body.querySelectorAll<HTMLElement>('.settings-panel'))) {
        const title = p.querySelector('.panel-title')?.textContent || '';
        const panelHit = whole || rowMatches(title, words);
        let inPanel = 0;
        for (const r of Array.from(p.querySelectorAll<HTMLElement>('.setting-row'))) {
          const show = panelHit || rowMatches(r.textContent || '', words);
          r.classList.toggle('is-filtered', !show);
          if (show) inPanel += 1;
        }
        p.classList.toggle('is-filtered', inPanel === 0 && !panelHit);
        found += inPanel + (panelHit && inPanel === 0 ? 1 : 0);
      }
      if (whole && found === 0) found = 1;
      m.box.classList.toggle('is-filtered', found === 0);
      hits += found;
    }
    if (emptyNote) {
      emptyNote.hidden = !searching || hits > 0;
      emptyNote.textContent = 'No setting matches "' + query.trim() + '".';
    }
  },
};
