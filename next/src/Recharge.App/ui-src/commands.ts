/** The command palette's commands (G3) and its keys. */
import { go } from './navigation.js';
import { call } from './bridge.js';
import { toast, toastHistory } from './components/toast.js';
import { modal } from './components/modal.js';
import { h } from './dom.js';
import { openPalette, openShortcutSheet, type Command } from './components/palette.js';
import { toggleSidebar } from './shell.js';
import { navAnimEnabled, setNavAnim } from './settings/navAnim.js';
import { glyphNavEnabled, setGlyphNav } from './settings/glyphNav.js';
import { displayPrefs, saveDisplay } from './settings/display.js';
import { gatherDiagnostics, openDiagnostics, setSounds, soundsEnabled, startTour } from './shellExtras.js';
import { MORE_SHORTCUTS, openBugReport, recentIds, rememberCommand, shortcutRows, withRecent } from './shellRound3.js';
import { SHORTCUTS } from './components/palette.js';

const page = (id: string, label: string, hash: string, iconName: string, keywords = '', group = 'Go to'): Command =>
  ({ id, label, group, icon: iconName, keywords, run: () => go(hash) });

export function appCommands(): Command[] {
  return [
    page('home', 'Home', '#/home', 'home', 'start dashboard'),
    page('library', 'Library', '#/library', 'library', 'installed content'),
    page('amp', 'Amplifier: new map', '#/amp/new', 'amplifier', 'editor create map make level'),
    page('forum', 'Forum', '#/community/forum', 'community', 'community posts threads'),
    page('players', 'Players', '#/community/players', 'community', 'people users profiles'),
    page('friends', 'Friends', '#/community/friends', 'community', 'people'),
    page('messages', 'Messages', '#/community/messages', 'community', 'dm chat servers social'),
    page('notebook', 'Notebook', '#/notebook', 'notebook', 'docs wiki help guide'),
    page('settings', 'Settings', '#/settings', 'settings', 'options preferences'),
    page('profile', 'Edit profile', '#/settings/profile', 'user', 'avatar frame banner name look'),
    page('about', 'About Recharge', '#/settings/about', 'info', 'version'),
    page('lib-all', 'All content', '#/library?kind=all', 'library', 'everything', 'Library'),
    page('lib-maps', 'Maps', '#/library?kind=maps', 'maps', 'levels courses', 'Library'),
    page('lib-mods', 'Mods', '#/library?kind=mods', 'mods', 'plugins', 'Library'),
    page('lib-skins', 'Skins', '#/library?kind=skins', 'skins', 'characters looks', 'Library'),
    page('lib-bg', 'Backgrounds and playlists', '#/library?kind=backgrounds', 'backgrounds', 'wallpaper', 'Library'),
    page('lib-games', 'Old game versions', '#/library?kind=games', 'gamepad', 'webgl games', 'Library'),
    page('lib-updates', 'Updates available', '#/library?kind=all&status=updates', 'refresh', 'update upgrade', 'Library'),
    page('lib-installed', 'Everything installed', '#/library?kind=all&status=installed', 'check', 'mine owned', 'Library'),
    {
      id: 'play', label: 'Play IGTAP (modded)', group: 'Actions', icon: 'play', keywords: 'launch start game run',
      run: () => { void call('game.launch', { modded: true }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error')); },
    },
    { id: 'sidebar', label: 'Toggle sidebar', group: 'Actions', icon: 'chevron-left', keywords: 'collapse expand', run: () => toggleSidebar() },
    { id: 'anim', label: 'Toggle animated navigation', group: 'Actions', icon: 'image', keywords: 'motion', run: () => setNavAnim(!navAnimEnabled()) },
    { id: 'glyphs', label: 'Toggle icons-only navigation', group: 'Actions', icon: 'image', keywords: 'glyph labels language', run: () => setGlyphNav(!glyphNavEnabled()) },
    { id: 'contrast', label: 'Toggle high contrast', group: 'Actions', icon: 'image', keywords: 'accessibility readable', run: () => { saveDisplay({ contrast: !displayPrefs().contrast }); } },
    { id: 'toasts', label: 'Recent notifications', group: 'Help', icon: 'bell', keywords: 'toast messages history log', run: () => openToastHistory() },
    { id: 'diag', label: 'Diagnostics report', group: 'Help', icon: 'info', keywords: 'bug report version debug support', run: () => { void openDiagnostics(); } },
    { id: 'tour', label: 'Show the tour again', group: 'Help', icon: 'sparkles', keywords: 'welcome intro help guide', run: () => startTour() },
    { id: 'sounds', label: 'Toggle UI sounds', group: 'Actions', icon: 'bell', keywords: 'click audio', run: () => { setSounds(!soundsEnabled()); toast(soundsEnabled() ? 'UI sounds on' : 'UI sounds off', 'info'); } },
    { id: 'keys', label: 'Keyboard shortcuts', group: 'Help', icon: 'info', keywords: 'keys hotkeys help', hint: '?', run: () => openAppShortcuts() },
    { id: 'bug', label: 'Report a bug', group: 'Help', icon: 'info', keywords: 'issue problem broken support feedback', run: () => { void openBugReport(gatherDiagnostics); } },
  ];
}

/** The app shortcut sheet: fixed keys, round 2-3 keys, and every palette command with a key hint. */
export function openAppShortcuts(): void {
  openShortcutSheet(shortcutRows([...SHORTCUTS, ...MORE_SHORTCUTS], appCommands()));
}

function openToastHistory(): void {
  const items = toastHistory();
  const list = h('div', { className: 'toast-history' });
  if (items.length === 0) list.appendChild(h('p', { className: 'dim', text: 'Nothing yet this session.' }));
  for (const t of items) {
    const row = h('div', { className: 'toast-history-row th-' + t.kind });
    row.append(h('span', { className: 'toast-history-time', text: new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }), h('span', { text: t.text }));
    list.appendChild(row);
  }
  modal({ title: 'Recent notifications', body: list });
}

/** Ctrl+P / Ctrl+Shift+P open the palette anywhere except the Amplifier (which keeps Ctrl+P for itself if it wants). */
export function initCommands(): void {
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'p' || event.altKey) return;
    if (document.querySelector('.amp-root')) return;
    event.preventDefault();
    const recent = withRecent(appCommands(), recentIds());
    openPalette(recent.map((c) => ({ ...c, run: () => { rememberCommand(c.id); c.run(); } })));
  });
  // ? opens the shortcut sheet when no field has focus (the Amplifier keeps its own sheet).
  window.addEventListener('keydown', (event) => {
    if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
    const t = event.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (document.querySelector('.amp-root, .modal-overlay')) return;
    event.preventDefault();
    openAppShortcuts();
  });
}
