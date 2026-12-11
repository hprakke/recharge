import { h, clear } from '../dom.js';
import { icon } from '../icons.js';
import { call, describeError, type AppInfo, type GameInfo } from '../bridge.js';
import { go } from '../navigation.js';
import { pageTemplate } from '../components/page.js';
import { button } from '../components/button.js';
import { toast } from '../components/toast.js';
import { emptyState, errorState } from '../components/emptyState.js';
import { authorName, imagesSettled, itemMedia, KIND_ICON } from '../components/itemCard.js';
import { invalidateInstalled, loadInstalled, loadKind, onHubChange } from '../lib/hub.js';
import { safeHref } from '../community/format.js';
import { perfRouteData } from '../perf.js';
import { currentUser, recheckProfile, sessionReady } from '../account/session.js';
import { refreshMpIdentity } from '../account/identity.js';
import { socialJson } from '../social/api.js';
import { messagesRoute, normalizeFriends, presenceLabel } from '../social/model.js';
import { openGameFolder } from '../settings/api.js';
import { PLAYED_KEY, readList, safeStore, toggleInList, writeList } from '../lib/libraryNav.js';
import { addUsage, dailyMap, personalStats, readRerolls, readUsage, usageText, USAGE_TICK_SECONDS, writeRerolls } from '../lib/library.js';
import {
  annotate, featuredMap, greeting, HOME_HIDDEN_KEY, hubStats, hubStatsLine, installedCounts, installedItems, isEmbeddedMod, itemRoute, KINDS, LAST_PLAYED_KEY,
  newestAcross, onlineFriends, parseLastPlayed, SUMMARY_GROUPS, timeAgo, tipOfDay, TIPS, updateLabel, updatesOf, whatsNewLines,
  type Item, type Kind, type Lists,
} from '../lib/library.js';
import type { PageModule } from '../router.js';

let root: HTMLElement | null = null;

/** Flipped's Patreon (the one the current app's home page links). */
const PATREON_URL = 'https://www.patreon.com/c/FlippedRecharger';

/** The official Patreon mark: a circle and the bar, filled, in the button's colour. */
function patreonGlyph(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 569 546');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shapes: Array<[string, Record<string, string>]> = [
    ['circle', { cx: '362.59', cy: '204.59', r: '204.59' }],
    ['rect', { width: '100', height: '545.8' }],
  ];
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(ns, tag);
    for (const [attribute, value] of Object.entries(attrs)) node.setAttribute(attribute, value);
    node.setAttribute('fill', 'currentColor');
    svg.appendChild(node);
  }
  return svg;
}

/** Flipped's PayPal. */
const PAYPAL_URL = 'https://paypal.me/Flipped1Hz';

/** The PayPal mark, filled in the button's colour. */
function paypalGlyph(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M7.076 21.337H2.47a.641.641 0 0 1-.633-.74L4.944.901C5.026.382 5.474 0 5.998 0h7.46c2.57 0 4.578.543 5.69 1.81 1.01 1.15 1.304 2.42 1.012 4.287-.023.143-.047.288-.077.437-.983 5.05-4.349 6.797-8.647 6.797h-2.19c-.524 0-.968.382-1.05.9l-1.12 7.106zm14.146-14.42a3.35 3.35 0 0 0-.607-.541c-.013.076-.026.175-.041.254-.93 4.778-4.005 7.201-9.138 7.201h-2.19a.563.563 0 0 0-.556.479l-1.187 7.527h-.506l-.24 1.516a.56.56 0 0 0 .554.647h3.882c.46 0 .85-.334.922-.788.06-.26.76-4.852.816-5.09a.932.932 0 0 1 .923-.788h.58c3.76 0 6.705-1.528 7.565-5.946.36-1.847.174-3.388-.777-4.471z');
  path.setAttribute('fill', 'currentColor');
  svg.appendChild(path);
  return svg;
}

let gameRow: HTMLElement | null = null;
let filterNote: HTMLElement | null = null;
let noMatches: HTMLElement | null = null;
let newHost: HTMLElement | null = null;
let updatesHost: HTMLElement | null = null;
/** #40: the side column (Play, Your library, Updates) and the "Your library" card in it. */
let sideHost: HTMLElement | null = null;
let libraryHost: HTMLElement | null = null;
/** The cards' grid: the updates card joins it only when there is an update to show. */
let homeGrid: HTMLElement | null = null;
/** C6: the map of the week card in the main column. */
let featuredHost: HTMLElement | null = null;
/** J4: the map of the day card, and the hub maps it picks from. */
let dailyHost: HTMLElement | null = null;
let dailyMaps: Item[] | null = null;
/** J3: the personal stats card, and what is installed (null until read). */
let myStatsHost: HTMLElement | null = null;
let lastMine: Item[] | null = null;
let generation = 0;

// J3: time in Recharge, counted a minute at a time while the window is visible, on this computer only.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.setInterval(() => {
    if (document.visibilityState === 'visible') addUsage(safeStore(), USAGE_TICK_SECONDS);
  }, USAGE_TICK_SECONDS * 1000);
}

function paintGame(info: GameInfo | null, error?: unknown): void {
  if (!gameRow) return;
  clear(gameRow);
  gameRow.classList.remove('is-ok', 'is-missing');
  gameRow.appendChild(icon('gamepad', 18));
  if (info && info.path) {
    gameRow.classList.add('is-ok');
    const text = h('span', { className: 'game-text', text: 'Installed at ' + info.path });
    text.title = info.path;
    gameRow.appendChild(text);
    return;
  }
  gameRow.classList.add('is-missing');
  gameRow.appendChild(h('span', { className: 'game-text', text: 'IGTAP not found · ' }));
  const setLocation = h('button', {
    className: 'link-btn',
    text: 'Set location',
    attrs: { type: 'button' },
  });
  setLocation.addEventListener('click', () => go('#/settings'));
  gameRow.appendChild(setLocation);
  if (error) gameRow.title = describeError(error);
}

let playButtons: HTMLButtonElement[] = [];
let moddedButton: HTMLButtonElement | null = null;
let closeButton: HTMLButtonElement | null = null;
let launching = false;
let runningTimer = 0;
const RUNNING_POLL_MS = 3000;

interface RunningState { running: boolean; modded: boolean | null }

/** While IGTAP runs, Play and Play modded give way to one button that closes it (saying which build is running). */
function paintRunning(state: RunningState): void {
  if (!closeButton) return;
  for (const b of playButtons) b.hidden = state.running;
  closeButton.hidden = !state.running;
  const label = closeButton.querySelector('span');
  if (label) label.textContent = state.modded === null ? 'Close IGTAP' : state.modded ? 'Close IGTAP (modded)' : 'Close IGTAP (vanilla)';
}

function pollRunning(): void {
  call<RunningState>('game.running', {}).then(paintRunning, () => { /* the game wasn't found: the status row says so */ });
}

function closeGame(): void {
  if (!closeButton) return;
  closeButton.disabled = true;
  call<{ closed?: number }>('game.close', {}).then((reply) => {
    toast(reply && reply.closed ? 'IGTAP closed.' : 'IGTAP had already closed.', 'success');
  }, (error) => {
    toast('Could not close the game: ' + describeError(error), 'error');
  }).finally(() => {
    window.setTimeout(() => { if (closeButton) closeButton.disabled = false; pollRunning(); }, 1500);
  });
}

interface LoaderMode { modded: boolean; loader: string; canModded: boolean; detail: string }

/** Starts IGTAP with the vanilla or the modded build (game.launch switches the game folder to it first). */
function launch(modded: boolean): void {
  if (launching) return;
  launching = true;
  for (const b of playButtons) b.disabled = true;
  // Re-read the profile and its look so the identity the game picks up (name, picture, frame) is current (#7).
  if (modded) { refreshMpIdentity(true); void recheckProfile(); }
  call<{ launched?: boolean; build?: string }>('game.launch', { modded }).then((reply) => {
    toast(reply && reply.launched === false ? 'The game is already running.' : 'Starting IGTAP ' + (modded ? 'modded' : 'vanilla') + '…', 'success');
    window.setTimeout(pollRunning, 2500);
  }, (error) => {
    toast('Could not start the game: ' + describeError(error), 'error');
  }).finally(() => {
    window.setTimeout(() => { launching = false; for (const b of playButtons) b.disabled = false; paintMode(); }, 4000);
  });
}

/** Play modded is only offered when a loader can provide the modded build; the reason shows on hover otherwise. */
function paintMode(): void {
  const target = moddedButton;
  if (!target) return;
  call<LoaderMode>('loader.mode', {}).then((mode) => {
    if (target !== moddedButton || launching) return;
    target.disabled = !mode.canModded;
    target.title = mode.canModded ? (mode.loader === 'legacy' ? 'Uses the loader the current Recharge app installed' : 'Starts the game with mods') : mode.detail;
  }, () => { /* the game wasn't found: the status row already says so */ });
}

function card(title: string, search: string, ...children: Node[]): HTMLElement {
  const node = h('section', { className: 'home-card panel', dataset: { search } });
  node.appendChild(h('h2', { className: 'panel-title', text: title }));
  for (const child of children) node.appendChild(child);
  return node;
}

// ---- Home overnight (H1-H8) ----

const hiddenCards = (): string[] => readList(safeStore(), HOME_HIDDEN_KEY);
let restoreHost: HTMLElement | null = null;
let statsLine: HTMLElement | null = null;
let friendsHost: HTMLElement | null = null;

/** A side card with a small × that hides it until "Show hidden cards" brings it back (H7). */
function dismissable(id: string, node: HTMLElement): HTMLElement {
  node.dataset.card = id;
  node.classList.add('home-card-dismissable');
  const close = h('button', { className: 'home-card-close', attrs: { type: 'button', title: 'Hide this card', 'aria-label': 'Hide this card' } });
  close.appendChild(icon('x', 14));
  close.addEventListener('click', () => {
    writeList(safeStore(), HOME_HIDDEN_KEY, toggleInList(hiddenCards().filter((c) => c !== id), id));
    node.remove();
    paintRestore();
  });
  node.appendChild(close);
  return node;
}

/** "Show hidden cards (n)": brings every hidden card back. */
function paintRestore(): void {
  if (!restoreHost) return;
  const count = hiddenCards().length;
  restoreHost.hidden = count === 0;
  restoreHost.replaceChildren();
  if (count === 0) return;
  const link = h('button', { className: 'link-btn', attrs: { type: 'button' }, text: 'Show hidden cards (' + count + ')' });
  link.addEventListener('click', () => {
    writeList(safeStore(), HOME_HIDDEN_KEY, []);
    buildExtras(generation);
  });
  restoreHost.appendChild(link);
}

/** The optional side cards (quick actions, last played, friends online, tip), minus the hidden ones, above the restore link. */
function buildExtras(token: number): void {
  if (!sideHost || !restoreHost) return;
  for (const old of Array.from(sideHost.querySelectorAll('[data-card]'))) old.remove();
  friendsHost = null;
  const hidden = hiddenCards();
  const add = (id: string, node: HTMLElement | null): void => {
    if (node && !hidden.includes(id)) sideHost?.insertBefore(dismissable(id, node), restoreHost);
  };
  add('quick', quickActionsCard());
  myStatsHost = card('Your stats', 'your stats personal installed maps played hours time in recharge');
  add('stats', myStatsHost);
  if (hidden.includes('stats')) myStatsHost = null;
  paintMyStats();
  add('lastPlayed', lastPlayedCard());
  if (!hidden.includes('friends')) {
    friendsHost = card('Friends online', 'friends online social people');
    friendsHost.appendChild(loadingRow());
    add('friends', friendsHost);
    void paintFriends(token);
  }
  add('tip', tipCard());
  if (!hidden.includes('whatsNew')) {
    const node = whatsNewCard();
    add('whatsNew', node);
    void paintWhatsNew(node, token);
  }
  paintRestore();
}

const WHATS_NEW_SHOWN = 4;

/** "What's new in Recharge" (C5): the first points of this build's release notes, the same text as the update popup. */
function whatsNewCard(): HTMLElement {
  const node = card("What's new in Recharge", "what's new in recharge release notes changelog update");
  node.appendChild(loadingRow());
  return node;
}

async function paintWhatsNew(node: HTMLElement, token: number): Promise<void> {
  let notes = '';
  let version = '';
  try {
    notes = ((await call<{ notes?: string }>('updates.releaseNotes')).notes || '').trim();
  } catch { /* no bridge or no notes: the card goes */ }
  if (token !== generation) return;
  const lines = whatsNewLines(notes, WHATS_NEW_SHOWN);
  if (lines.length === 0) { node.remove(); return; }
  try { version = ((await call<AppInfo>('app.info')).version || '').trim(); } catch { /* the card works without it */ }
  if (token !== generation) return;
  const list = h('ul', { className: 'home-whatsnew' });
  for (const line of lines) list.appendChild(h('li', { text: line }));
  const nodes: Node[] = [];
  if (version) nodes.push(h('p', { className: 'home-whatsnew-version dim', text: 'Version ' + version }));
  nodes.push(list);
  fillCard(node, ...nodes);
}

/** Map of the week (C6): the same hub map for everyone all ISO week. */
function paintFeatured(maps: Item[] | null): void {
  if (!featuredHost) return;
  const pick = maps ? featuredMap(maps, new Date()) : null;
  if (!pick) { featuredHost.hidden = true; return; }
  featuredHost.hidden = false;
  const tile = hubTile(pick);
  tile.classList.add('home-featured-tile');
  fillCard(featuredHost, tile);
}

/** Your stats (J3): items installed, maps you marked played, and time spent in Recharge, all counted on this computer. */
function paintMyStats(): void {
  if (!myStatsHost) return;
  const store = safeStore();
  const stats = personalStats(lastMine, readList(store, PLAYED_KEY), readUsage(store));
  const list = h('dl', { className: 'home-mystats' });
  const row = (label: string, value: string, title: string): void => {
    list.appendChild(h('div', { className: 'home-mystat', title }, h('dt', { text: label }), h('dd', { text: value })));
  };
  row('Items installed', stats.installed < 0 ? '…' : String(stats.installed), 'Maps, mods, skins and backgrounds installed (built-in mods not counted)');
  row('Maps played', String(stats.mapsPlayed), 'Maps you marked "Played" in the Library');
  row('Time in Recharge', usageText(stats.seconds), 'Counted while the Recharge window is visible');
  fillCard(myStatsHost, list);
}

/** Map of the day (J4): the same hub map for everyone all day; Reroll picks another (remembered until tomorrow). */
function paintDaily(): void {
  if (!dailyHost) return;
  const now = new Date();
  const week = dailyMaps ? featuredMap(dailyMaps, now) : null;
  const pick = dailyMaps ? dailyMap(dailyMaps, now, readRerolls(safeStore(), now), week) : null;
  if (!pick) { dailyHost.hidden = true; return; }
  dailyHost.hidden = false;
  const tile = hubTile(pick);
  tile.classList.add('home-featured-tile');
  const reroll = button('Reroll', { kind: 'ghost', icon: 'refresh', title: 'Pick another map for today' });
  reroll.addEventListener('click', () => {
    const at = new Date();
    writeRerolls(safeStore(), at, readRerolls(safeStore(), at) + 1);
    paintDaily();
  });
  fillCard(dailyHost, tile, reroll);
}

/** New map, Upload, Open game folder (H8). */
function quickActionsCard(): HTMLElement {
  const row = h('div', { className: 'home-quick' });
  row.append(
    button('New map', { kind: 'secondary', icon: 'amplifier', title: 'Start a new map in the Amplifier', onClick: () => go('#/amp/new') }),
    button('Upload', { kind: 'secondary', icon: 'plus', title: 'Publish a mod, map or skin to the hub', onClick: () => go('#/library?view=uploads&upload=1') }),
    button('Game folder', {
      kind: 'secondary', icon: 'folder', title: 'Open the IGTAP folder',
      onClick: () => void openGameFolder().catch((error) => toast(describeError(error), 'error')),
    })
  );
  return card('Quick actions', 'quick actions new map upload open game folder amplifier', row);
}

/** Tip of the day, with "Next tip" to step through the rest (H5). */
function tipCard(): HTMLElement {
  let offset = 0;
  const text = h('p', { className: 'home-tip-text', text: tipOfDay(new Date()) });
  const next = h('button', { className: 'link-btn', attrs: { type: 'button' }, text: 'Next tip' });
  next.addEventListener('click', () => { offset += 1; text.textContent = tipOfDay(new Date(), TIPS, offset); });
  return card('Tip of the day', 'tip of the day help shortcuts', text, next);
}

/** The map last started from Recharge (H2): played again in one click, or opened in the Library. Null when none. */
function lastPlayedCard(): HTMLElement | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(LAST_PLAYED_KEY); } catch { /* none */ }
  const last = parseLastPlayed(raw);
  if (!last) return null;
  const link = h('a', { className: 'mini-row', attrs: { href: itemRoute({ kind: last.kind, id: last.id }) } });
  const badge = h('span', { className: 'mini-icon kind-maps' });
  badge.appendChild(icon(KIND_ICON.maps, 18));
  const text = h('span', { className: 'mini-text' });
  text.appendChild(h('span', { className: 'mini-name', text: last.name }));
  const when = timeAgo(last.at, Date.now());
  if (when) text.appendChild(h('span', { className: 'mini-sub', text: 'Played ' + when }));
  link.append(badge, text);
  const play = button('Play again', { kind: 'primary', icon: 'play', title: 'Start the game straight into this map' });
  play.classList.add('home-wide-btn');
  play.addEventListener('click', () => {
    play.disabled = true;
    call('game.testMap', { folder: last.folder }).then(() => {
      try { localStorage.setItem(LAST_PLAYED_KEY, JSON.stringify({ ...last, at: Date.now() })); } catch { /* not remembered */ }
      toast('Starting ' + last.name + '…', 'success');
    }, (error) => toast('Could not start the map: ' + describeError(error), 'error'))
      .finally(() => window.setTimeout(() => { play.disabled = false; }, 3000));
  });
  return card('Last played', 'last played map play again', link, play);
}

/** Friends who are online, joinable ones first; each opens the conversation with them (H4). Only when signed in. */
async function paintFriends(token: number): Promise<void> {
  const host = friendsHost;
  if (!host) return;
  const me = await sessionReady().catch(() => null);
  if (token !== generation || !friendsHost) return;
  // Signed out: no friends card at all (removed, so the page search never brings it back empty).
  if (!me) { host.remove(); return; }
  host.hidden = false;
  try {
    const data = normalizeFriends(await socialJson('GET', '/api/friends'));
    if (token !== generation) return;
    const online = onlineFriends(data.friends, 6);
    if (online.length === 0) {
      fillCard(host, h('p', { className: 'dim', text: data.friends.length ? 'None of your friends are online.' : 'No friends yet.' }),
        h('a', { className: 'link-btn', attrs: { href: '#/community/friends' }, text: 'Open friends' }));
      return;
    }
    const list = h('div', { className: 'home-friends' });
    for (const friend of online) {
      const row = h('a', { className: 'home-friend', attrs: { href: messagesRoute(friend.username), title: 'Message ' + friend.username } });
      row.appendChild(h('span', { className: 'home-friend-dot is-' + friend.state }));
      row.appendChild(h('span', { className: 'home-friend-name', text: friend.username }));
      row.appendChild(h('span', { className: 'home-friend-state', text: presenceLabel(friend.state, friend.detail) }));
      list.appendChild(row);
    }
    fillCard(host, list, h('a', { className: 'link-btn', attrs: { href: '#/community/friends' }, text: 'All friends' }));
  } catch (error) {
    if (token !== generation) return;
    fillCard(host, h('p', { className: 'dim', text: 'Friends could not be loaded (' + describeError(error) + ').' }));
  }
}

export const homePage: PageModule = {
  title: 'Home',

  async mount(el): Promise<void> {
    const page = pageTemplate({
      title: 'Home',
    });
    root = page;

    const hero = h('section', { className: 'home-hero panel' });
    hero.appendChild(
      h('img', {
        className: 'hero-logo',
        attrs: { src: 'assets/logo.png', alt: 'Recharge logo' },
      })
    );
    const copy = h('div', { className: 'hero-copy' });
    // H1: "Good evening, name" (the name once the session is known).
    const hello = h('p', { className: 'home-greeting', text: greeting(new Date().getHours(), currentUser()?.username) });
    copy.appendChild(hello);
    void sessionReady().then((me) => { hello.textContent = greeting(new Date().getHours(), me?.username); }, () => undefined);
    const actions = h('div', { className: 'hero-actions' });
    const vanilla = button('Play', { kind: 'primary', icon: 'play', title: 'Starts the game without mods', onClick: () => launch(false) });
    const modded = button('Play modded', { kind: 'secondary', icon: 'sparkles', title: 'Starts the game with mods', onClick: () => launch(true) });
    playButtons = [vanilla, modded];
    moddedButton = modded;
    const close = button('Close IGTAP', { kind: 'danger', icon: 'x', title: 'Closes the running game', onClick: closeGame });
    close.hidden = true;
    closeButton = close;
    actions.append(vanilla, modded, close);
    paintMode();
    pollRunning();
    window.clearInterval(runningTimer);
    runningTimer = window.setInterval(pollRunning, RUNNING_POLL_MS);
    copy.appendChild(actions);

    gameRow = h('div', { className: 'game-status', attrs: { role: 'status' } });
    gameRow.appendChild(icon('gamepad', 18));
    gameRow.appendChild(h('span', { className: 'game-text', text: 'Looking for IGTAP…' }));
    copy.appendChild(gameRow);
    hero.appendChild(copy);

    filterNote = h('p', { className: 'filter-note', hidden: true });
    page.content.appendChild(filterNote);
    noMatches = h('div', { className: 'no-matches', hidden: true });
    noMatches.appendChild(icon('search', 22));
    noMatches.appendChild(h('span', { text: 'Nothing on this page matches that search.' }));
    page.content.appendChild(noMatches);

    // #40: two columns. The side holds what you act on (Play, your library, updates); the main column is the hub.
    const layout = h('div', { className: 'home-layout' });
    const side = (sideHost = h('div', { className: 'home-side' }));
    side.appendChild(hero);
    updatesHost = card('Updates available', 'updates available installed library refresh');
    libraryHost = card('Your library', 'your library installed maps mods skins backgrounds');
    libraryHost.appendChild(loadingRow());
    side.appendChild(libraryHost);
    restoreHost = h('div', { className: 'home-restore', hidden: true });
    side.appendChild(restoreHost);
    const grid = (homeGrid = h('div', { className: 'home-grid home-main' }));
    newHost = card('New on the hub', 'new on the hub newest recent items');
    newHost.classList.add('home-card-wide');
    // H6: how much the hub holds, filled once the lists load.
    statsLine = h('p', { className: 'home-stats dim', hidden: true });
    newHost.appendChild(statsLine);
    newHost.appendChild(loadingRow());
    grid.appendChild(newHost);
    featuredHost = card('Map of the week', 'map of the week featured');
    featuredHost.classList.add('home-featured');
    featuredHost.hidden = true;
    grid.appendChild(featuredHost);
    dailyHost = card('Map of the day', 'map of the day daily random reroll');
    dailyHost.classList.add('home-featured', 'home-daily');
    dailyHost.hidden = true;
    grid.appendChild(dailyHost);
    layout.append(side, grid);
    page.content.appendChild(layout);

    // bottom-right of the main menu: one "Support Me!" pill with Patreon + PayPal, each opened through the bridge.
    const openVia = (url: string) => (event: MouseEvent): void => {
      const safe = safeHref(url);
      event.preventDefault();
      if (!safe) return;
      call('open.url', { url: safe }).catch((error: unknown) => toast(describeError(error), 'error'));
    };
    const support = h('div', { className: 'home-support' });
    support.appendChild(h('span', { className: 'home-support-label', text: 'Support Me!' }));
    const patreonBtn = h('a', { className: 'home-support-link home-support-patreon', attrs: { href: PATREON_URL, title: 'Support on Patreon' } });
    patreonBtn.appendChild(patreonGlyph());
    patreonBtn.addEventListener('click', openVia(PATREON_URL));
    const paypalBtn = h('a', { className: 'home-support-link home-support-paypal', attrs: { href: PAYPAL_URL, title: 'Support on PayPal' } });
    paypalBtn.appendChild(paypalGlyph());
    paypalBtn.addEventListener('click', openVia(PAYPAL_URL));
    support.appendChild(patreonBtn);
    support.appendChild(paypalBtn);
    page.content.appendChild(support);

    el.appendChild(page);
    const token = ++generation;
    buildExtras(token);
    unsubscribe?.();
    unsubscribe = onHubChange(() => { if (token === generation) void loadData(token); });
    await Promise.race([Promise.all([loadGame(), loadData(token)]), new Promise((resolve) => window.setTimeout(resolve, 15000))]);
    if (token === generation) perfRouteData();
    if (token === generation) await imagesSettled(el, 8000);
  },

  unmount(): void {
    generation += 1;
    unsubscribe?.();
    unsubscribe = null;
    root = null;
    newHost = updatesHost = homeGrid = sideHost = libraryHost = featuredHost = dailyHost = myStatsHost = null;
    restoreHost = statsLine = friendsHost = null;
    gameRow = null;
    playButtons = [];
    moddedButton = null;
    closeButton = null;
    window.clearInterval(runningTimer);
    runningTimer = 0;
    filterNote = null;
    noMatches = null;
  },

  filter(query: string): void {
    if (!root) return;
    const term = query.trim().toLowerCase();
    const cards = Array.from(root.querySelectorAll('.home-card')) as HTMLElement[];
    let shown = 0;
    for (const cardNode of cards) {
      const text = (cardNode.dataset.search || '') + ' ' + (cardNode.textContent || '');
      const visible = !term || text.toLowerCase().includes(term);
      cardNode.hidden = !visible;
      if (visible) shown += 1;
    }
    if (filterNote) {
      filterNote.hidden = !term;
      filterNote.textContent = term ? 'Filtering this page for “' + query + '”.' : '';
    }
    if (noMatches) noMatches.hidden = !term || shown > 0;
  },
};

let unsubscribe: (() => void) | null = null;

async function loadGame(): Promise<void> {
  try {
    const info = await call<GameInfo>('game.find');
    paintGame(info);
  } catch (error) {
    paintGame({ path: null }, error);
  }
}

function loadingRow(): HTMLElement {
  return h('p', { className: 'dim', text: 'Loading…' });
}

function miniRow(item: Item, sub: string): HTMLElement {
  const row = h('a', { className: 'mini-row', attrs: { href: itemRoute(item) } });
  const badge = h('span', { className: 'mini-icon kind-' + item.kind });
  badge.appendChild(icon(KIND_ICON[item.kind], 18));
  row.appendChild(badge);
  const text = h('span', { className: 'mini-text' });
  text.appendChild(h('span', { className: 'mini-name', text: item.name }));
  text.appendChild(h('span', { className: 'mini-sub', text: sub }));
  row.appendChild(text);
  return row;
}

const UPDATES_SHOWN = 5;
const GROUP_LABEL: Record<(typeof SUMMARY_GROUPS)[number], [string, string]> = {
  maps: ['Maps', 'maps'], mods: ['Mods', 'mods'], skins: ['Skins', 'skins'], backgrounds: ['Backgrounds', 'backgrounds'],
};

/** "Your library": one row per Library group with its installed count, each opening that group's Installed view. */
function paintLibrary(counts: ReturnType<typeof installedCounts> | null): void {
  if (!libraryHost) return;
  if (!counts) { fillCard(libraryHost, h('p', { className: 'dim', text: 'Your installed items could not be read.' })); return; }
  const list = h('div', { className: 'home-lib' });
  for (const group of SUMMARY_GROUPS) {
    const [label, iconName] = GROUP_LABEL[group];
    const row = h('a', { className: 'home-lib-row', attrs: { href: '#/library?kind=' + group + '&view=installed' } });
    row.appendChild(icon(iconName, 18));
    row.appendChild(h('span', { className: 'home-lib-label', text: label }));
    row.appendChild(h('span', { className: 'home-lib-count', text: String(counts[group]) }));
    list.appendChild(row);
  }
  fillCard(libraryHost, list);
}

function fillCard(host: HTMLElement | null, ...nodes: Node[]): void {
  if (!host) return;
  const title = host.querySelector('.panel-title');
  const close = host.querySelector(':scope > .home-card-close');
  host.replaceChildren(...(title ? [title] : []), ...nodes, ...(close ? [close] : []));
}

/** A New-on-the-hub tile: the item's picture, then its name, creator and a two-line description. The card is full
 *  width and the tiles sit four per row, two rows of them (8), so the card stays compact. */
function hubTile(item: Item): HTMLElement {
  const tile = h('a', {
    className: 'hub-tile',
    attrs: { href: itemRoute(item), 'aria-label': item.name },
  });
  tile.appendChild(itemMedia(item));
  const body = h('div', { className: 'hub-tile-body' });
  body.appendChild(h('div', { className: 'hub-tile-name', text: item.name, title: item.name }));
  if (item.author) body.appendChild(authorName(item.author, item.color, 'hub-tile-author'));
  if (item.description) body.appendChild(h('p', { className: 'hub-tile-desc', text: item.description, title: item.description }));
  tile.appendChild(body);
  return tile;
}

/** Apply every pending update in place (no navigation), then repaint the home page. */
async function updateAll(btn: HTMLButtonElement, updates: Item[], mapNames: string[]): Promise<void> {
  if (btn.disabled) return;
  btn.disabled = true;
  const label = btn.querySelector('span');
  if (label) label.textContent = 'Updating…';
  let ok = 0;
  const failed: string[] = [];
  for (const item of updates) {
    try {
      await call('library.update', { kind: item.kind, id: item.id, ...(item.kind === 'maps' ? { otherNames: mapNames } : {}) });
      ok++;
    } catch (error) {
      failed.push(item.name);
      console.error('update failed for ' + item.id + ': ' + describeError(error));
    }
  }
  invalidateInstalled();
  if (failed.length) toast('Updated ' + ok + ', could not update ' + failed.length + ' (' + failed.join(', ') + ')', 'error');
  else toast(ok === 1 ? 'Updated 1 item' : 'Updated ' + ok + ' items', 'success');
  void loadData(generation);
}

async function loadData(token: number): Promise<void> {
  const lists = { maps: null, mods: null, skins: null, backgrounds: null, playlists: null, games: null } as Lists;
  const failed: Kind[] = [];
  let installed = null as Awaited<ReturnType<typeof loadInstalled>> | null;
  await Promise.all([
    loadInstalled(false).then((data) => { installed = data; }, (error) => console.error('installed scan failed: ' + describeError(error))),
    ...KINDS.map((kind) =>
      loadKind(kind, false).then(
        (items) => { lists[kind] = items; },
        (error) => { failed.push(kind); console.error('hub list ' + kind + ' failed: ' + describeError(error)); }
      )
    ),
  ]);
  if (token !== generation) return;

  const mine = installedItems(installed, lists);

  const annotated = {} as Lists;
  for (const kind of KINDS) annotated[kind] = lists[kind] ? annotate((lists[kind] as Item[]).filter((item) => !isEmbeddedMod(item)), installed) : null;
  const updates = updatesOf(mine);
  paintLibrary(installed ? installedCounts(mine) : null);
  const fresh = newestAcross(annotated, 8);
  paintFeatured(annotated.maps);
  dailyMaps = annotated.maps;
  paintDaily();
  lastMine = installed ? mine : null;
  paintMyStats();
  const stats: Node[] = [];
  if (statsLine) {
    const line = hubStatsLine(hubStats(lists));
    statsLine.textContent = line ? 'On the hub: ' + line : '';
    statsLine.hidden = !line;
    stats.push(statsLine);
  }
  if (fresh.length > 0) {
    const tiles = h('div', { className: 'hub-tile-grid' });
    for (const item of fresh) tiles.appendChild(hubTile(item));
    fillCard(newHost, ...stats, tiles);
  } else if (failed.length > 0) {
    fillCard(newHost, ...stats, errorState('The hub could not be reached, so there is nothing new to show.', () => { void loadData(generation); }));
  } else {
    fillCard(newHost, ...stats, emptyState('sparkles', 'Nothing yet', 'New items from the hub will show up here.'));
  }

  if (updates.length > 0 && updatesHost) {
    const head = h('p', { className: 'updates-count' }, h('strong', { text: String(updates.length) }), updates.length === 1 ? ' update available' : ' updates available');
    // "Update all" applies every pending update in place — no menu change.
    const more = button('Update all', { kind: 'primary', icon: 'download' });
    more.classList.add('updates-all-btn');
    more.addEventListener('click', () => void updateAll(more, updates, (annotated.maps || []).map((m) => m.name)));
    // A short list in the side column; the rest are a click away in the Library.
    const list = h('div', { className: 'updates-list' });
    for (const item of updates.slice(0, UPDATES_SHOWN)) list.appendChild(miniRow(item, updateLabel(item, item.installed ?? null)));
    const extra = updates.length - UPDATES_SHOWN;
    const nodes: Node[] = [head, list];
    if (extra > 0) nodes.push(h('a', { className: 'link-btn updates-more', attrs: { href: '#/library?kind=' + updates[UPDATES_SHOWN].kind + '&view=updates' }, text: 'and ' + extra + ' more' }));
    nodes.push(more);
    fillCard(updatesHost, ...nodes);
    // Pending updates sit right under Play: they are the next thing to do.
    if (sideHost && !updatesHost.isConnected) sideHost.insertBefore(updatesHost, sideHost.children[1] ?? null);
  } else if (updatesHost && updatesHost.isConnected) {
    updatesHost.remove();
  }
}
