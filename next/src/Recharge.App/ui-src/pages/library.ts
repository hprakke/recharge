import { h } from '../dom.js';
import { describeError } from '../bridge.js';
import { buildRoute, type PageModule, type ParsedRoute, type Query } from '../router.js';
import { replace, closePanel, go } from '../navigation.js';
import { setSearchText } from '../shell.js';
import { pageTemplate, type PageTemplateElement } from '../components/page.js';
import { tabs } from '../components/tabs.js';
import { selectControl } from '../components/select.js';
import { skeletonCards } from '../components/skeleton.js';
import { button } from '../components/button.js';
import { cardGrid } from '../components/cardGrid.js';
import { emptyState, errorState } from '../components/emptyState.js';
import { favouriteButton, itemCard, KIND_ICON, selectableCard, setCellSelected, imagesSettled } from '../components/itemCard.js';
import { call } from '../bridge.js';
import { toast } from '../components/toast.js';
import { uploadsView } from '../account/uploads.js';
import { openUploadForm } from '../account/uploadForm.js';
import { currentUser, sessionReady } from '../account/session.js';
import { openAuthModal } from '../account/index.js';
import { buildDetail, loadingDetail, notFoundDetail, type Detail, type DetailOptions } from '../components/detail.js';
import { clearCache, hubStatus, loadInstalled, loadKind, onHubChange, onHubStatus, peekInstalled, peekKind } from '../lib/hub.js';
import { modal } from '../components/modal.js';
import { perfRouteData } from '../perf.js';
import { matchesElsewhere, matchesStatus, readStatus, statusCounts, STATUS_FILTERS, STATUS_LABEL, tabForKey, type StatusFilter } from '../lib/libraryNav.js';
import {
  DENSITIES, DENSITY_KEY, FAV_KEY, gridStep, hasTag, LAYOUTS, LAYOUT_KEY, matchesAuthor, moreByAuthor, pickRandom, pushRecent, queuePlan,
  readChoice, readList, readTabSorts, RECENT_KEY, safeStore, sortForTab, TAB_SORT_KEY, toggleFavourite, writeList,
  type Density, type Layout,
} from '../lib/libraryNav.js';
import {
  decodeModpack, encodeModpack, findCollection, HIDDEN_KEY, modpackKeys, neighbourKey, planModpack, PLAYED_KEY, readCollections, readRatings,
  withoutHidden, type Collection,
} from '../lib/libraryNav.js';
import { authorProfile, compareRows, selectableKeys, tagCloud, type CloudTag } from '../lib/libraryNav.js';
import { icon } from '../icons.js';
import {
  actionsOf, annotate, HUB_BASE, installedItems, offlineNote, itemRoute, KINDS, KIND_LABEL, isEmbeddedMod, matchesQuery, setItemBase, SORTS, sortItems, updatesOf,
  type InstalledData, type Item, type Kind, type Lists, type Sort,
} from '../lib/library.js';

/** The Library groups everything by kind: Maps, Mods, Skins, Games and Backgrounds (which includes playlists). */
type Group = 'all' | 'maps' | 'mods' | 'skins' | 'games' | 'backgrounds';
type View = 'installed' | 'browse' | 'updates' | 'uploads';
/** view null = not chosen yet: Installed when this kind has anything installed, else Browse. */
type State = {
  kind: Group; view: View | null; show: 'all' | Kind; status: StatusFilter; sort: Sort; q: string;
  /** Only starred items; only this author's items; only items whose description carries this #tag. */
  fav: boolean; author: string; tag: string;
  /** Only items in this collection (C1); '' for no collection filter. */
  col: string;
};

interface GroupInfo { label: string; icon: string; kinds: Kind[]; views: View[]; empty: string }
const GROUPS: Record<Group, GroupInfo> = {
  // One Browse view per kind: installed, updatable and browsable items all together (status shown on the card).
  // Everything in one list (#39): a kind tag on each card says what it is.
  all: { label: 'All', icon: 'library', kinds: ['maps', 'mods', 'skins', 'backgrounds', 'playlists', 'games'], views: ['browse'], empty: 'Everything you install shows up here.' },
  maps: { label: 'Maps', icon: 'maps', kinds: ['maps'], views: ['browse'], empty: 'Maps you install show up here.' },
  mods: { label: 'Mods', icon: 'mods', kinds: ['mods'], views: ['browse'], empty: 'Mods you install show up here.' },
  skins: { label: 'Skins', icon: 'skins', kinds: ['skins'], views: ['browse'], empty: 'Skins you install show up here.' },
  backgrounds: { label: 'Backgrounds', icon: 'backgrounds', kinds: ['backgrounds', 'playlists'], views: ['browse'], empty: 'Backgrounds and playlists you install show up here.' },
  games: { label: 'Games', icon: 'gamepad', kinds: ['games'], views: ['browse'], empty: '' },
};
const GROUP_IDS = Object.keys(GROUPS) as Group[];
const VIEW_LABEL: Record<View, string> = { installed: 'Installed', browse: 'Browse', updates: 'Updates', uploads: 'Your uploads' };
const SORT_LABEL: Record<Sort, string> = { new: 'Newest', updated: 'Recently updated', name: 'Name A–Z', author: 'Author A–Z', popular: 'Popular' };

let uploads: { element: HTMLElement; ready: Promise<void>; filter(query: string): void; reload(): void } | null = null;

const DEFAULT_STATE: State = { kind: 'maps', view: null, show: 'all', status: 'any', sort: 'new', q: '', fav: false, author: '', tag: '', col: '' };

// Library overnight: remembered layout, starred items, and the per-tab sort.
let density: Density = 'comfortable';
let layout: Layout = 'grid';
let favs = new Set<string>();
let recentHost: HTMLElement | null = null;
/** The items last drawn (after every filter), by key: for author clicks and Surprise me. */
let shownItems: Item[] = [];
/** Updatable items in the current tab and search, for Update all. */
let lastUpdatable: Item[] = [];
let lastFavCount = 0;
let lastTags: CloudTag[] = [];
let lastSurprise: Item | undefined;
// Library round 2: collections (C1), played marks and ratings (C2), hidden items (C9), the open panel's item (C10).
let collections: Collection[] = [];
let played = new Set<string>();
let ratings: Record<string, number> = {};
let hidden = new Set<string>();
let showHidden = false;
let lastHiddenCount = 0;
let panelKey = '';
let offlineHost: HTMLElement | null = null;
let unsubscribeStatus: (() => void) | null = null;

function readPersonal(): void {
  const store = safeStore();
  collections = readCollections(store);
  played = new Set(readList(store, PLAYED_KEY));
  ratings = readRatings(store);
  hidden = new Set(readList(store, HIDDEN_KEY));
}

function rememberSort(group: Group, sort: Sort): void {
  const store = safeStore();
  if (!store) return;
  try { store.setItem(TAB_SORT_KEY, JSON.stringify({ ...readTabSorts(store), [group]: sort })); } catch { /* just not remembered */ }
}

/** The list state last shown, so a detail panel opens over the same list. */
let lastList: State = { ...DEFAULT_STATE };
let state: State = { ...DEFAULT_STATE };
let page: PageTemplateElement | null = null;
let generation = 0;

let lists: Lists = emptyLists();
let errors: Partial<Record<Kind, string>> = {};
let pending = new Set<string>();
let installed: InstalledData | null = null;
let installedError = '';

let kindHost: HTMLElement | null = null;
let filtersHost: HTMLElement | null = null;
let actionsHost: HTMLElement | null = null;
let summary: HTMLElement | null = null;
let listHost: HTMLElement | null = null;
let detail: Detail | null = null;
let renderTimer = 0;

// The install queue: click a card's corner check to queue it, then install them all one after the other.
type QueueState = { state: 'queued' | 'installing' | 'installed' | 'removing' | 'removed' | 'failed'; message?: string };
const queue = new Map<string, Item>();
const queueState = new Map<string, QueueState>();
let queueRunning = false;
let queueBar: HTMLElement | null = null;
const itemKey = (item: Item): string => item.kind + ':' + item.id;
const gameFound = (): boolean => !installed || !!installed.game;
/** Browse cards can be selected to install or update them, or (installed ones) to remove several at once. */
const canQueue = (item: Item): boolean => {
  if (state.view !== 'browse') return false;
  const actions = actionsOf(item, gameFound());
  return actions.canInstall || actions.canRemove;
};
const painted = new Map<HTMLElement, string>();

function emptyLists(): Lists {
  return { maps: null, mods: null, skins: null, backgrounds: null, playlists: null, games: null };
}

const groupKinds = (): Kind[] => GROUPS[state.kind].kinds;
const groupViews = (): View[] => GROUPS[state.kind].views;

/** Reads the route. The old ?mode=discover and kind=all links still land somewhere sensible. */
export function readState(route: ParsedRoute, fallback: State): State {
  const base = route.isPanel ? fallback : DEFAULT_STATE;
  const rawKind = route.query.kind || base.kind;
  const kind: Group = (GROUP_IDS as string[]).includes(rawKind) ? (rawKind as Group) : rawKind === 'playlists' ? 'backgrounds' : base.kind;
  const rawView = route.query.view || (route.query.mode === 'discover' ? 'browse' : route.query.mode) || (route.isPanel ? base.view || '' : '');
  const view = (GROUPS[kind].views as string[]).includes(rawView) || rawView === 'uploads' ? (rawView as View) : null;
  // No sort in the address: the tab's remembered sort (#L11).
  const sort = route.query.sort || (route.isPanel ? base.sort : sortForTab(readTabSorts(safeStore()), kind, SORTS, 'new'));
  const show = route.query.show || (rawKind === 'playlists' ? 'playlists' : base.show);
  return {
    kind,
    view: GROUPS[kind].views.length === 1 ? GROUPS[kind].views[0] : view,
    show: (GROUPS[kind].kinds as string[]).includes(show) ? (show as Kind) : 'all',
    status: route.isPanel && !route.query.status ? base.status : readStatus(route.query.status),
    sort: (SORTS as string[]).includes(sort) ? (sort as Sort) : 'new',
    q: route.isPanel ? base.q : route.query.q || '',
    fav: route.isPanel && !route.query.fav ? base.fav : route.query.fav === '1',
    author: route.isPanel && !route.query.author ? base.author : route.query.author || '',
    tag: route.isPanel && !route.query.tag ? base.tag : (route.query.tag || '').toLowerCase(),
    col: route.isPanel && !route.query.col ? base.col : route.query.col || '',
  };
}

function queryFor(value: State): Query {
  const query: Query = { kind: value.kind, sort: value.sort };
  if (value.view) query.view = value.view;
  if (value.show !== 'all') query.show = value.show;
  if (value.status !== 'any') query.status = value.status;
  if (value.fav) query.fav = '1';
  if (value.author) query.author = value.author;
  if (value.tag) query.tag = value.tag;
  if (value.col) query.col = value.col;
  if (value.q) query.q = value.q;
  return query;
}

function baseRoute(value: State): string {
  return buildRoute('/library', queryFor(value));
}

const currentView = (): View => state.view || 'browse';

/** Items for the current view, before search and sort. */
function modeItems(kinds: Kind[] = groupKinds()): Item[] {
  const withStatus: Lists = emptyLists();
  for (const kind of KINDS) withStatus[kind] = lists[kind] ? annotate(lists[kind] as Item[], installed) : null;
  if (currentView() === 'browse') {
    const out: Item[] = [];
    const seen = new Set<string>();
    for (const kind of kinds) for (const item of withStatus[kind] || []) if (!isEmbeddedMod(item)) { out.push(item); seen.add(item.kind + ':' + item.id); }
    // Local-only installed items (not on the hub) belong in the merged Browse too.
    for (const item of installedItems(installed, lists)) {
      if (item.local && kinds.includes(item.kind) && !seen.has(item.kind + ':' + item.id)) out.push(item);
    }
    return out;
  }
  const mine = installedItems(installed, lists).filter((item) => kinds.includes(item.kind));
  return currentView() === 'updates' ? updatesOf(mine) : mine;
}

function loadingNow(): boolean {
  if (currentView() === 'browse') return groupKinds().some((kind) => pending.has(kind));
  return pending.has('installed') || groupKinds().some((kind) => pending.has(kind));
}

function schedule(): void {
  if (renderTimer) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = 0;
    render();
  }, 16);
}

function fetchKind(kind: Kind, force: boolean): Promise<void> {
  const token = generation;
  pending.add(kind);
  delete errors[kind];
  return loadKind(kind, force).then(
    (items) => {
      if (token !== generation) return;
      lists[kind] = items;
      pending.delete(kind);
      schedule();
    },
    (error) => {
      if (token !== generation) return;
      console.error('hub list ' + kind + ' failed: ' + describeError(error));
      errors[kind] = describeError(error);
      pending.delete(kind);
      schedule();
    }
  );
}

function fetchInstalled(force: boolean): Promise<void> {
  const token = generation;
  pending.add('installed');
  installedError = '';
  return loadInstalled(force).then(
    (data) => {
      if (token !== generation) return;
      installed = data;
      pending.delete('installed');
      schedule();
    },
    (error) => {
      if (token !== generation) return;
      console.error('installed scan failed: ' + describeError(error));
      installedError = describeError(error);
      pending.delete('installed');
      schedule();
    }
  );
}

function loadAll(force: boolean): Promise<unknown> {
  const jobs: Array<Promise<void>> = [fetchInstalled(force)];
  for (const kind of KINDS) jobs.push(fetchKind(kind, force));
  return Promise.all(jobs);
}

function syncRoute(): void {
  lastList = { ...state };
  replace(baseRoute(state));
  render();
}

/** Rebuild a bar section only when what it shows changed, and keep keyboard focus on the same button. */
function paintInto(host: HTMLElement | null, signature: string, build: () => Node[]): void {
  if (!host || painted.get(host) === signature) return;
  painted.set(host, signature);
  const focused = host.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.value : undefined;
  host.replaceChildren(...build());
  if (focused !== undefined) host.querySelector<HTMLElement>('[data-value="' + focused + '"]')?.focus();
}

/** Opens the Upload form (sign-in first when signed out); afterwards the Your uploads list is shown fresh. */
function startUpload(preset: { repo?: string } = {}): void {
  if (!currentUser()) { openAuthModal('login'); return; }
  openUploadForm(() => {
    if (state.view === 'uploads') uploads?.reload();
    else { state.view = 'uploads'; syncRoute(); }
  }, preset);
}

/** How many items the hub offers for a group (summed over its kinds); -1 until every kind's list has loaded. */
export function availableCount(group: Group, loaded: Lists): number {
  let total = 0;
  for (const kind of GROUPS[group].kinds) {
    const list = loaded[kind];
    if (!list) return -1;
    total += list.filter((item) => !isEmbeddedMod(item)).length;
  }
  return total;
}
function installedCount(group: Group): number {
  return installed ? installedItems(installed, lists).filter((item) => GROUPS[group].kinds.includes(item.kind)).length : -1;
}

/** "Export template" as a small dropdown: download a starter skin sheet or an example mod to edit. */
function exportTemplateMenu(): HTMLElement {
  const EXPORTS: Record<string, string> = {
    skins: HUB_BASE + '/api/skin-template',
    mods: HUB_BASE + '/api/mod-template',
  };
  const wrap = selectControl(
    [
      { value: '', label: 'Export template' },
      { value: 'skins', label: 'Example skin sheet' },
      { value: 'mods', label: 'Example mod' },
    ],
    {
      value: '',
      onChange: (value) => {
        const select = wrap.querySelector('select') as HTMLSelectElement | null;
        if (select) select.selectedIndex = 0; // snap the label back to "Export template"
        const url = EXPORTS[value];
        if (url) call('open.url', { url }).catch((error) => toast(describeError(error), 'error'));
      },
    }
  );
  wrap.classList.add('export-menu');
  wrap.title = 'Download a starter template to edit';
  return wrap;
}

function renderBar(shown: number): void {
  const uploadsOn = state.view === 'uploads';
  const counts = GROUP_IDS.map((id) => availableCount(id, lists));
  paintInto(kindHost, GROUP_IDS.map((id, i) => id + counts[i]).join() + (uploadsOn ? '|u' : '|' + state.kind), () => [
    tabs(
      GROUP_IDS.map((id, i) => ({ value: id, label: GROUPS[id].label, icon: GROUPS[id].icon, count: counts[i] > 0 ? counts[i] : undefined })),
      { value: uploadsOn ? 'none' : state.kind, onChange: (value) => chooseKind(value as Group) }
    ),
  ]);
  paintInto(actionsHost, 'a' + uploadsOn + state.kind, () => [
    // "New map" now lives in the Amplifier side tab; the bar keeps Export / Upload / Refresh.
    ...(!uploadsOn ? [exportTemplateMenu()] : []),
    ...(!uploadsOn
      ? [button('Modpack', { kind: 'ghost', icon: 'mods', title: 'Share your mods and skins as a code, or install from one', onClick: openModpack })]
      : []),
    button('Upload', {
      kind: 'primary',
      icon: 'plus',
      title: 'Publish a mod, map or skin to the hub',
      onClick: () => startUpload(),
    }),
    // "Your uploads" now lives in the account menu (your profile). Here we only offer the way back.
    ...(uploadsOn
      ? [button('Back to library', {
          kind: 'ghost',
          icon: 'chevron-left',
          onClick: () => { state.view = null; syncRoute(); },
        })]
      : []),
    button('Refresh', {
      kind: 'ghost',
      icon: 'refresh',
      title: 'Reload from the hub',
      onClick: () => {
        clearCache();
        lists = emptyLists();
        installed = null;
        void loadAll(true);
        render();
      },
    }),
  ]);
  if (uploadsOn) {
    paintInto(filtersHost, 'none', () => [h('div', { className: 'filter-spacer' }), actionsHost as HTMLElement]);
    return;
  }
  const info = GROUPS[state.kind];
  const view = currentView();
  const updatable = queueRunning ? 0 : lastUpdatable.length;
  const signature = [state.kind, view, state.show, state.status, state.sort, shown, Object.values(lastStatusCounts).join(','),
    state.fav, lastFavCount, updatable, density, layout, state.col, collections.map((c) => c.name + c.keys.length).join(','),
    showHidden, lastHiddenCount].join('|');
  paintInto(filtersHost, signature, () => [
    info.views.length > 1
      ? tabs(info.views.map((v) => ({ value: v, label: VIEW_LABEL[v] })), {
        value: view,
        onChange: (value) => {
          state.view = value as View;
          syncRoute();
        },
      })
      : statusChips(),
    h('div', { className: 'filter-spacer' }),
    h('span', { className: 'filter-count', text: shown + (shown === 1 ? ' item' : ' items') }),
    // Every pending update in this tab, through the same queue runner as the cards (#L7).
    ...(updatable > 0
      ? [button('Update all (' + updatable + ')', {
          kind: 'primary', icon: 'refresh', title: 'Update every item in this tab that has a newer version',
          onClick: () => void runItems(lastUpdatable.slice()),
        })]
      : []),
    ...(state.kind === 'maps'
      ? [button('Surprise me', { kind: 'ghost', icon: 'sparkles', title: 'Open a random map from this list', onClick: surpriseMe })]
      : []),
    layoutToggles(),
    selectControl(
      SORTS.map((sort) => ({ value: sort, label: SORT_LABEL[sort] })),
      { label: 'Sort', value: state.sort, onChange: (value) => { state.sort = value as Sort; rememberSort(state.kind, state.sort); syncRoute(); } }
    ),
    actionsHost as HTMLElement,
  ]);
  const sub = filtersHost?.firstElementChild;
  if (sub && sub.classList.contains('tabs')) sub.classList.add('tabs-sub');
}

function toggleQueued(item: Item): void {
  if (queueRunning) return;
  const key = itemKey(item);
  if (queue.has(key)) { queue.delete(key); queueState.delete(key); } else { queue.set(key, item); queueState.delete(key); }
  // Incremental: touch only this card and the queue bar, so no thumbnail is rebuilt or refetched.
  const cell = findCell(key);
  if (cell) { setCellSelected(cell, item.name, queue.has(key)); renderQueueBar(); } else render();
}

function findCell(key: string): HTMLElement | null {
  return listHost ? Array.from(listHost.querySelectorAll<HTMLElement>('.item-cell')).find((c) => c.dataset.key === key) || null : null;
}

function clearQueue(): void {
  if (queueRunning) return;
  const keys = Array.from(queue.keys());
  queue.clear();
  queueState.clear();
  for (const key of keys) {
    const cell = findCell(key);
    if (cell) setCellSelected(cell, cell.querySelector('.card-name')?.textContent || '', false);
  }
  renderQueueBar();
}

function renderQueueBar(): void {
  if (!queueBar) return;
  const items = Array.from(queue.values());
  queueBar.hidden = items.length === 0;
  if (items.length === 0) { queueBar.replaceChildren(); return; }
  // Selected items split into what can be installed or updated, and what can be removed (#L9).
  const plan = queuePlan(items, (item) => actionsOf(item, gameFound()));
  const installs = plan.install.length;
  const updates = plan.update.length;
  const parts = [installs > 0 ? 'Install ' + installs : '', updates > 0 ? 'Update ' + updates : ''].filter(Boolean).join(' · ');
  const done = items.filter((item) => ['installed', 'removed', 'failed'].includes(queueState.get(itemKey(item))?.state || '')).length;
  const nodes: Node[] = [
    h('span', { className: 'queue-count', text: queueRunning ? 'Working: ' + done + ' of ' + items.length : items.length + ' selected' }),
    h('div', { className: 'filter-spacer' }),
    button('Clear', { kind: 'ghost', disabled: queueRunning, onClick: clearQueue }),
  ];
  // Select all shown (J9) and Compare two (J1).
  const more = queueRunning ? 0 : selectableKeys(shownItems, itemKey, canQueue, new Set(queue.keys())).length;
  if (more > 0) nodes.splice(2, 0, button('Select all (+' + more + ')', { kind: 'ghost', title: 'Also select every other item shown that can be installed, updated or removed', onClick: selectAllShown }));
  if (items.length === 2 && !queueRunning) nodes.push(button('Compare', { kind: 'secondary', title: 'Compare the two selected items side by side', onClick: () => openCompare(items[0], items[1]) }));
  if (plan.remove.length > 0) nodes.push(removeButton(plan.remove));
  if (parts || queueRunning) {
    nodes.push(button(queueRunning ? 'Working…' : parts, {
      kind: 'primary', icon: 'download', disabled: queueRunning, onClick: () => void runItems(plan.install.concat(plan.update)),
    }));
  }
  queueBar.replaceChildren(...nodes);
}

/** "Remove N": a second click within 4 s confirms (a backup of each item is kept, as with the detail panel's Remove). */
function removeButton(items: Item[]): HTMLButtonElement {
  const label = 'Remove ' + items.length;
  let confirming = false;
  const remove = button(label, { kind: 'danger', icon: 'x', disabled: queueRunning, title: 'Remove the selected installed items (a backup is kept)' });
  remove.addEventListener('click', () => {
    const text = remove.querySelector('span');
    if (!confirming) {
      confirming = true;
      if (text) text.textContent = 'Click again to remove ' + items.length;
      window.setTimeout(() => { confirming = false; if (text) text.textContent = label; }, 4000);
      return;
    }
    void runItems(items, true);
  });
  return remove;
}

/**
 * Installs (or, with remove, removes) the given items - the queue, one card's button, or Update all - one item at a time,
 * then reloads what is installed once. Failed items stay selected so they can be retried.
 */
async function runItems(items: Item[], remove = false): Promise<void> {
  if (queueRunning || items.length === 0) return;
  queueRunning = true;
  const token = generation;
  const doneState = remove ? 'removed' : 'installed';
  for (const item of items) queueState.set(itemKey(item), { state: 'queued' });
  render();
  let ok = 0;
  for (const item of items) {
    const key = itemKey(item);
    queueState.set(key, { state: remove ? 'removing' : 'installing' });
    render();
    try {
      const command = remove ? 'library.remove' : item.status === 'update' ? 'library.update' : 'library.install';
      await call(command, { kind: item.kind, id: item.id, ...(item.kind === 'maps' ? { otherNames: (lists.maps || []).map((m) => m.name) } : {}) });
      queueState.set(key, { state: doneState });
      ok += 1;
    } catch (error) {
      queueState.set(key, { state: 'failed', message: describeError(error) });
    }
    if (token === generation) render();
  }
  queueRunning = false;
  clearCache();
  await fetchInstalled(true);
  for (const item of items) if (queueState.get(itemKey(item))?.state === doneState) queue.delete(itemKey(item));
  for (const item of items) if (queueState.get(itemKey(item))?.state === doneState || !queue.has(itemKey(item))) queueState.delete(itemKey(item));
  const failed = items.length - ok;
  const verb = remove ? 'removed' : 'installed';
  toast(failed ? ok + ' ' + verb + ', ' + failed + ' failed' : (ok === 1 ? '1 item ' + verb : ok + ' items ' + verb), failed ? 'error' : 'success');
  if (token === generation) render(); else renderQueueBar();
}

/** Everything / Installed / Updates / Not installed, with counts for the current tab and search. */
let lastStatusCounts: Record<StatusFilter, number> = { any: 0, installed: 0, updates: 0, new: 0 };

function statusChips(): HTMLElement {
  const row = h('div', { className: 'status-chips', attrs: { role: 'group', 'aria-label': 'Show' } });
  for (const status of STATUS_FILTERS) {
    const count = lastStatusCounts[status];
    if (status !== 'any' && status !== state.status && count === 0) continue;
    const chip = h('button', {
      className: 'status-chip' + (status === state.status ? ' is-on' : ''),
      attrs: { type: 'button', 'aria-pressed': status === state.status ? 'true' : 'false' },
    });
    chip.appendChild(h('span', { text: STATUS_LABEL[status] }));
    if (status !== 'any') chip.appendChild(h('span', { className: 'status-chip-count', text: String(count) }));
    chip.addEventListener('click', () => {
      if (state.status === status) return;
      state.status = status;
      syncRoute();
    });
    row.appendChild(chip);
  }
  // Favourites (#L1): a toggle that combines with the status above, shown once anything here is starred.
  if (lastFavCount > 0 || state.fav) {
    const chip = h('button', {
      className: 'status-chip status-chip-fav' + (state.fav ? ' is-on' : ''),
      attrs: { type: 'button', 'aria-pressed': state.fav ? 'true' : 'false', title: 'Only show starred items' },
    });
    chip.appendChild(h('span', { text: '★ Favourites' }));
    chip.appendChild(h('span', { className: 'status-chip-count', text: String(lastFavCount) }));
    chip.addEventListener('click', () => { state.fav = !state.fav; syncRoute(); });
    row.appendChild(chip);
  }
  // Collections (C1): a picker once any collection exists.
  if (collections.length > 0 || state.col) {
    const on = !!state.col;
    const pick = h('select', {
      className: 'status-chip status-chip-col' + (on ? ' is-on' : ''),
      attrs: { 'aria-label': 'Collection', title: 'Only show one of your collections' },
    }) as HTMLSelectElement;
    pick.appendChild(h('option', { text: 'Collections', attrs: { value: '' } }));
    for (const c of collections) pick.appendChild(h('option', { text: c.name + ' (' + c.keys.length + ')', attrs: { value: c.name } }));
    pick.value = findCollection(collections, state.col)?.name || '';
    pick.addEventListener('change', () => { state.col = pick.value; syncRoute(); });
    row.appendChild(pick);
  }
  // Hidden items (C9): "Show hidden" brings the not-interested ones back into the list.
  if (lastHiddenCount > 0 || showHidden) {
    const chip = h('button', {
      className: 'status-chip status-chip-hidden' + (showHidden ? ' is-on' : ''),
      attrs: { type: 'button', 'aria-pressed': showHidden ? 'true' : 'false', title: 'Show the items you marked "Not interested"' },
    });
    chip.appendChild(h('span', { text: 'Show hidden' }));
    chip.appendChild(h('span', { className: 'status-chip-count', text: String(lastHiddenCount) }));
    chip.addEventListener('click', () => { showHidden = !showHidden; render(); });
    row.appendChild(chip);
  }
  return row;
}

/** A small "Played" mark and your rating on the card (C2), and a dimmed look for hidden items while they are shown (C9). */
function withPersonal(card: HTMLElement, item: Item): HTMLElement {
  const key = itemKey(item);
  const badges = card.querySelector('.card-badges');
  if (badges && played.has(key)) badges.appendChild(h('span', { className: 'badge badge-played', text: 'Played' }));
  const stars = ratings[key];
  if (badges && stars) badges.appendChild(h('span', { className: 'badge badge-rating', text: '★' + stars, attrs: { title: 'Your rating: ' + stars + ' of 5' } }));
  if (hidden.has(key)) card.classList.add('is-hidden-item');
  return card;
}

/** Share the installed mods and skins as a code, or paste one to see what it holds and install the rest (C7). */
function openModpack(): void {
  const mine = installedItems(installed, lists).filter((item) => !isEmbeddedMod(item));
  const keys = modpackKeys(mine);
  const body = h('div', { className: 'modpack' });
  body.appendChild(h('p', { className: 'dim', text: keys.length
    ? 'Your ' + keys.length + (keys.length === 1 ? ' hub mod or skin' : ' hub mods and skins') + ' as one code. Items that are only on this computer are left out.'
    : 'You have no mods or skins from the hub installed, so there is nothing to share yet.' }));
  const code = encodeModpack(keys);
  const out = h('textarea', { className: 'modpack-code', attrs: { readonly: 'true', rows: '3', 'aria-label': 'Your modpack code' } }) as HTMLTextAreaElement;
  out.value = keys.length ? code : '';
  const copy = button('Copy code', {
    kind: 'secondary', icon: 'check', disabled: keys.length === 0,
    onClick: () => {
      const done = (): void => { toast('Modpack code copied', 'success'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, () => { out.select(); });
      else out.select();
    },
  });
  body.append(out, h('div', { className: 'modpack-row' }, copy));
  body.appendChild(h('h3', { className: 'detail-h', text: 'Install from a code' }));
  const input = h('textarea', { className: 'modpack-code', attrs: { rows: '3', placeholder: 'Paste a modpack code (RCP1:…)', 'aria-label': 'Modpack code to install' } }) as HTMLTextAreaElement;
  const result = h('div', { className: 'modpack-result', attrs: { role: 'status' } });
  let dialog: HTMLElement | null = null;
  const check = button('Check code', {
    kind: 'secondary',
    onClick: () => {
      const decoded = decodeModpack(input.value);
      result.replaceChildren();
      if ('error' in decoded) { result.appendChild(h('p', { className: 'detail-status error', text: decoded.error })); return; }
      const plan = planModpack(decoded.keys, (key) => {
        const at = key.indexOf(':');
        const found = lookup(key.slice(0, at), key.slice(at + 1));
        return found && !found.local ? found : null;
      });
      const installable = plan.install.filter((item) => actionsOf(item, gameFound()).canInstall);
      const line = (text: string): HTMLElement => h('p', { className: 'modpack-line', text });
      if (plan.install.length) result.appendChild(line('To install: ' + plan.install.map((item) => item.name).join(', ')));
      if (plan.have.length) result.appendChild(line('Already installed: ' + plan.have.map((item) => item.name).join(', ')));
      if (plan.missing.length) result.appendChild(line('Not on the hub (skipped): ' + plan.missing.length));
      if (installable.length < plan.install.length) result.appendChild(line(gameFound() ? 'Some items cannot be installed right now.' : 'IGTAP was not found. Set its location in Settings.'));
      if (installable.length === 0) { if (!plan.install.length) result.appendChild(line('Nothing new to install.')); return; }
      result.appendChild(button('Install ' + installable.length, {
        kind: 'primary', icon: 'download', disabled: queueRunning,
        onClick: () => {
          (dialog?.querySelector('.modal-actions .btn') as HTMLElement | null)?.click(); // close the dialog its own way
          void runItems(installable);
        },
      }));
    },
  });
  body.append(input, h('div', { className: 'modpack-row' }, check), result);
  dialog = modal({ title: 'Modpack', body, actions: [{ label: 'Close' }] });
}

/** Compact / comfortable density (#L3) and list / grid layout (#L4), both remembered. */
function layoutToggles(): HTMLElement {
  const wrap = h('div', { className: 'lib-toggles', attrs: { role: 'group', 'aria-label': 'Layout' } });
  const toggle = (label: string, title: string, on: boolean, flip: () => void): HTMLElement => {
    const b = h('button', { className: 'lib-toggle' + (on ? ' is-on' : ''), text: label, attrs: { type: 'button', title, 'aria-pressed': on ? 'true' : 'false' } });
    b.addEventListener('click', flip);
    return b;
  };
  wrap.append(
    toggle('Compact', 'Smaller cards, more on screen', density === 'compact', () => {
      density = density === 'compact' ? 'comfortable' : 'compact';
      safeStore()?.setItem(DENSITY_KEY, density);
      render();
    }),
    toggle('List', 'Show rows instead of cards', layout === 'list', () => {
      layout = layout === 'list' ? 'grid' : 'list';
      safeStore()?.setItem(LAYOUT_KEY, layout);
      render();
    })
  );
  return wrap;
}

/** Opens a random map from the list as it is filtered now (#L12). */
function surpriseMe(): void {
  const maps = shownItems.filter((item) => item.kind === 'maps');
  const pick = pickRandom(maps, Math.random, lastSurprise);
  if (!pick) { toast('No maps in this list to pick from.', 'info'); return; }
  lastSurprise = pick;
  go(itemRoute(pick));
}

/** Every card sits in a cell with a favourite star (#L1); selectable cards already have one. */
function withFavStar(card: HTMLElement, item: Item): HTMLElement {
  const key = itemKey(item);
  let cell = card;
  if (!card.classList.contains('item-cell')) {
    cell = h('div', { className: 'item-cell' }, card);
    cell.dataset.key = key;
  }
  cell.appendChild(favouriteButton(item.name, favs.has(key), () => {
    const on = toggleFavourite(key);
    if (on) favs.add(key); else favs.delete(key);
    // Unstarring under the Favourites filter takes the card away; otherwise only the chip count changes.
    if (state.fav && !on) render();
    else { lastFavCount += on ? 1 : -1; renderBar(shownItems.length); }
    return on;
  }));
  return cell;
}

/** The last 8 opened items, newest first, as small links above the list (#L2). Hidden while searching or filtering. */
function renderRecent(): void {
  if (!recentHost) return;
  const filtering = state.q || state.author || state.tag || state.fav || state.view === 'uploads';
  const found = filtering ? [] : readList(safeStore(), RECENT_KEY).map((key) => {
    const at = key.indexOf(':');
    return at > 0 ? lookup(key.slice(0, at), key.slice(at + 1)) : null;
  }).filter((item): item is Item => !!item);
  const signature = found.map(itemKey).join('|');
  if (painted.get(recentHost) === signature) return;
  painted.set(recentHost, signature);
  recentHost.hidden = found.length === 0;
  if (found.length === 0) { recentHost.replaceChildren(); return; }
  const row = h('div', { className: 'recent-row' });
  for (const item of found) {
    const link = h('a', { className: 'recent-chip kind-' + item.kind, attrs: { href: itemRoute(item), title: item.name } });
    link.appendChild(icon(KIND_ICON[item.kind], 16));
    link.appendChild(h('span', { className: 'recent-name', text: item.name }));
    row.appendChild(link);
  }
  recentHost.replaceChildren(h('span', { className: 'recent-label', text: 'Recently viewed' }), row);
}

function recordRecent(item: Item): void {
  const store = safeStore();
  writeList(store, RECENT_KEY, pushRecent(readList(store, RECENT_KEY), itemKey(item)));
}

/** A removable chip for an active author or tag filter. */
function filterChip(label: string, onRemove: () => void): HTMLElement {
  const chip = h('button', { className: 'filter-chip', attrs: { type: 'button', title: 'Remove this filter' } });
  chip.appendChild(h('span', { text: label }));
  chip.appendChild(icon('x', 14));
  chip.addEventListener('click', onRemove);
  return chip;
}

/** A tag naming the kind, for cards in the All tab. */
function withKindTag(card: HTMLElement, item: Item): HTMLElement {
  if (state.kind !== 'all') return card;
  const badges = card.querySelector('.card-badges');
  if (badges) badges.insertBefore(h('span', { className: 'badge badge-kind kind-' + item.kind, text: KIND_LABEL[item.kind] }), badges.firstChild);
  return card;
}

function chooseKind(kind: Group): void {
  if (kind === state.kind && state.view !== 'uploads') return;
  // Each tab keeps the sort last chosen in it (#L11).
  const sort = sortForTab(readTabSorts(safeStore()), kind, SORTS, 'new');
  state = { ...state, kind, view: GROUPS[kind].views.length === 1 ? GROUPS[kind].views[0] : null, show: 'all', sort };
  syncRoute();
}

function renderSummary(): void {
  if (!summary) return;
  summary.replaceChildren();
  if (state.sort === 'popular') summary.appendChild(h('span', { className: 'summary-hint', text: 'No popularity data yet, so Popular keeps the hub order.' }));
  if (state.q) {
    summary.appendChild(h('span', { className: 'summary-search', text: 'Search: ' + state.q }));
    // Matches in the other tabs, one click away (#39).
    const groupKindsMap = {} as Record<Group, Kind[]>;
    for (const id of GROUP_IDS) groupKindsMap[id] = GROUPS[id].kinds;
    const elsewhere = matchesElsewhere(modeItems(KINDS), state.kind, groupKindsMap, (item) => matchesQuery(item, state.q) && matchesStatus(item, state.status));
    if (elsewhere.length > 0) {
      const hint = h('span', { className: 'summary-elsewhere' });
      hint.appendChild(h('span', { className: 'summary-sep', text: '·' }));
      hint.appendChild(h('span', { text: state.kind === 'all' ? 'Jump to ' : 'Also in ' }));
      elsewhere.forEach((entry, i) => {
        if (i > 0) hint.appendChild(h('span', { text: ', ' }));
        const link = h('button', { className: 'link-button', attrs: { type: 'button' }, text: GROUPS[entry.group].label + ' (' + entry.count + ')' });
        link.addEventListener('click', () => chooseKind(entry.group));
        hint.appendChild(link);
      });
      summary.appendChild(hint);
    }
  }
  // Active author (#L6) and tag (#L13) filters, each removable; otherwise the most used #tags here, one click to filter.
  if (state.author) {
    summary.appendChild(filterChip('By ' + state.author, () => { state.author = ''; syncRoute(); }));
    summary.appendChild(authorCard(state.author));
  }
  if (state.tag) summary.appendChild(filterChip('#' + state.tag, () => { state.tag = ''; syncRoute(); }));
  else if (lastTags.length > 0) {
    const row = h('span', { className: 'tag-chips tag-cloud', attrs: { role: 'group', 'aria-label': 'Tags' } });
    row.appendChild(h('span', { className: 'tag-chips-label', text: 'Tags' }));
    for (const entry of lastTags) {
      const chip = h('button', { className: 'tag-chip tag-w' + entry.weight, text: '#' + entry.tag, attrs: { type: 'button', title: entry.count + (entry.count === 1 ? ' item' : ' items') } });
      chip.addEventListener('click', () => { state.tag = entry.tag; syncRoute(); });
      row.appendChild(chip);
    }
    summary.appendChild(row);
  }
}

/** The author page (J10): who they are in numbers, above their items (the list is filtered to them). */
function authorCard(author: string): HTMLElement {
  const profile = authorProfile(modeItems(KINDS), author);
  const card = h('div', { className: 'author-card', attrs: { role: 'note', 'aria-label': 'About ' + profile.author } });
  card.appendChild(h('strong', { className: 'author-card-name', text: profile.author }));
  const kinds = profile.byKind.map((entry) => entry.count + ' ' + KIND_LABEL[entry.kind].toLowerCase() + (entry.count === 1 ? '' : 's')).join(', ');
  const parts = [
    profile.total + (profile.total === 1 ? ' item' : ' items') + (kinds ? ': ' + kinds : ''),
    profile.installed ? profile.installed + ' installed' : '',
    profile.first ? (profile.first === profile.latest ? 'uploaded ' + profile.first : 'uploading since ' + profile.first + ', latest ' + profile.latest) : '',
  ].filter(Boolean);
  card.appendChild(h('span', { className: 'author-card-facts dim', text: parts.join(' · ') }));
  if (state.kind !== 'all') {
    const all = h('button', { className: 'link-button', attrs: { type: 'button' }, text: 'Show all their kinds' });
    all.addEventListener('click', () => chooseKind('all'));
    card.appendChild(all);
  }
  return card;
}

/** Compare two selected items side by side (J1); rows that differ are marked. */
function openCompare(a: Item, b: Item): void {
  const table = h('table', { className: 'compare-table' });
  table.appendChild(h('thead', {}, h('tr', {}, h('th', { text: '' }), h('th', { text: a.name }), h('th', { text: b.name }))));
  const body = h('tbody');
  for (const row of compareRows(a, b)) {
    body.appendChild(h('tr', { className: row.same ? 'is-same' : 'is-diff' },
      h('th', { text: row.label, attrs: { scope: 'row' } }), h('td', { text: row.a }), h('td', { text: row.b })));
  }
  table.appendChild(body);
  const links = h('div', { className: 'compare-links' });
  for (const item of [a, b]) links.appendChild(h('a', { className: 'link-btn', attrs: { href: itemRoute(item) }, text: 'Open ' + item.name }));
  let dialog: HTMLElement | null = null;
  // opening one closes the dialog its own way
  links.addEventListener('click', () => (dialog?.querySelector('.modal-actions .btn') as HTMLElement | null)?.click());
  dialog = modal({ title: 'Compare', body: h('div', { className: 'compare' }, table, links), actions: [{ label: 'Close' }] });
}

/** Select every shown item that can be selected (J9), for bulk install, update or remove. */
function selectAllShown(): void {
  if (queueRunning) return;
  for (const key of selectableKeys(shownItems, itemKey, canQueue, new Set(queue.keys()))) {
    const item = shownItems.find((entry) => itemKey(entry) === key);
    if (!item) continue;
    queue.set(key, item);
    queueState.delete(key);
    const cell = findCell(key);
    if (cell) setCellSelected(cell, item.name, true);
  }
  renderQueueBar();
}

/** One merged Browse view holds installed, updatable and browsable items together. */
function resolveView(): void {
  if (state.view) return;
  state.view = 'browse';
  lastList = { ...state };
  replace(baseRoute(state));
}

function render(): void {
  if (!page || !listHost) return;
  resolveView();
  const host = listHost;
  if (state.view === 'uploads') {
    // Your hub submissions, drawn by the account's own view.
    renderBar(0);
    summary?.replaceChildren();
    if (!uploads) uploads = uploadsView();
    if (uploads.element.parentNode !== host) host.replaceChildren(uploads.element);
    uploads.filter(state.q);
    return;
  }
  if (!state.view) {
    // Waiting for the installed scan to choose between Installed and Browse.
    renderBar(0);
    summary?.replaceChildren();
    host.replaceChildren(skeletonCards(8));
    return;
  }

  let items = modeItems().filter((item) => state.show === 'all' || item.kind === state.show);
  if (state.q) items = items.filter((item) => matchesQuery(item, state.q));
  if (state.author) items = items.filter((item) => matchesAuthor(item, state.author));
  lastTags = state.tag ? [] : tagCloud(items, 24); // the tag cloud (J8)
  if (state.tag) items = items.filter((item) => hasTag(item, state.tag));
  const inCollection = findCollection(collections, state.col);
  if (state.col) items = items.filter((item) => !!inCollection && inCollection.keys.includes(itemKey(item)));
  lastHiddenCount = items.filter((item) => hidden.has(itemKey(item))).length;
  items = withoutHidden(items, hidden, showHidden);
  lastStatusCounts = statusCounts(items);
  lastUpdatable = items.filter((item) => item.status === 'update' && actionsOf(item, gameFound()).canInstall);
  lastFavCount = items.filter((item) => favs.has(itemKey(item))).length;
  items = items.filter((item) => matchesStatus(item, state.status));
  if (state.fav) items = items.filter((item) => favs.has(itemKey(item)));
  items = sortItems(items, state.sort);
  shownItems = items;
  renderBar(items.length);
  renderSummary();
  renderRecent();
  host.classList.toggle('is-compact', density === 'compact');
  host.classList.toggle('is-rows', layout === 'list');

  const loading = loadingNow();
  const nodes: Node[] = [];

  if (currentView() === 'browse') {
    for (const kind of groupKinds()) {
      const message = errors[kind];
      if (!message) continue;
      nodes.push(
        errorState(KIND_LABEL[kind] + 's could not be loaded (' + message + ').', () => {
          void fetchKind(kind, true).then(() => render());
          render();
        })
      );
    }
  } else if (installedError) {
    nodes.push(errorState('Your installed items could not be read (' + installedError + ').', () => void fetchInstalled(true)));
  }

  if (items.length > 0) {
    nodes.push(cardGrid(items, (item) => {
      const key = itemKey(item);
      if (!canQueue(item) && !queue.has(key)) return withFavStar(withPersonal(withKindTag(itemCard(item), item), item), item);
      return withFavStar(withPersonal(withKindTag(selectableCard(item, {
        key,
        selected: queue.has(key),
        canSelect: canQueue(item) && !queueRunning,
        state: queueState.get(key)?.state,
        message: queueState.get(key)?.message,
        onToggle: () => toggleQueued(item),
        // the corner install button only for what can be installed or updated (removable items can be selected too)
        onInstall: actionsOf(item, gameFound()).canInstall ? () => void runItems([item]) : undefined,
        busy: queueRunning,
      }), item), item), item);
    }, { minWidth: layout === 'list' ? 320 : density === 'compact' ? 160 : 220 }));
  } else if (loading) {
    nodes.push(skeletonCards(8));
  } else if (nodes.length === 0) {
    nodes.push(emptyForView());
  }
  host.replaceChildren(...nodes);
  renderQueueBar();
}

function emptyForView(): HTMLElement {
  if (state.fav || state.author || state.tag || state.col) {
    const onlyFav = state.fav && !state.author && !state.tag && !state.col;
    const onlyCol = !!state.col && !state.fav && !state.author && !state.tag;
    const what = onlyFav ? 'No favourites here' : onlyCol ? 'Nothing from this collection here' : 'Nothing matches these filters';
    const body = onlyFav ? 'Star an item (☆ on its card) to keep it here.'
      : onlyCol ? 'Add items to "' + state.col + '" from their detail panel, or look in another tab.'
      : 'Nothing in ' + GROUPS[state.kind].label + ' matches the author, tag, collection or favourites filter.';
    return emptyState('search', what, body, {
      label: 'Clear filters',
      kind: 'secondary',
      onClick: () => { state.fav = false; state.author = ''; state.tag = ''; state.col = ''; syncRoute(); },
    });
  }
  if (state.status !== 'any') {
    return emptyState('search', 'Nothing ' + STATUS_LABEL[state.status].toLowerCase() + ' here', 'Nothing in ' + GROUPS[state.kind].label + ' matches this filter.', {
      label: 'Show everything',
      kind: 'secondary',
      onClick: () => { state.status = 'any'; syncRoute(); },
    });
  }
  if (state.q) {
    return emptyState('search', 'No matches', 'Nothing matches "' + state.q + '". Try fewer words.', {
      label: 'Clear search',
      kind: 'secondary',
      onClick: () => {
        state.q = '';
        setSearchText('');
        syncRoute();
      },
    });
  }
  if (state.view === 'updates') {
    return emptyState('check', "Everything's up to date", 'Nothing you have installed has a newer version on the hub.');
  }
  if (state.view === 'installed') {
    if (installed && !installed.game) {
      return emptyState('gamepad', 'IGTAP not found', 'Set the game location in Settings to see what is installed.', {
        label: 'Open settings',
        kind: 'secondary',
        onClick: () => go('#/settings'),
      });
    }
    return emptyState('download', 'Nothing installed here', GROUPS[state.kind].empty, {
      label: 'Browse ' + GROUPS[state.kind].label.toLowerCase(),
      kind: 'primary',
      onClick: () => {
        state.view = 'browse';
        syncRoute();
      },
    });
  }
  return emptyState('search', 'Nothing here yet', 'The hub has nothing of this kind right now.');
}

function lookup(kind: string, id: string): Item | null {
  const k = kind as Kind;
  const hubItem = (lists[k] || []).find((item) => item.id === id);
  if (hubItem) {
    const [annotated] = annotate([hubItem], installed, lists.maps || []);
    return annotated;
  }
  return installedItems(installed, lists).find((item) => item.kind === k && item.id === id) || null;
}

/** Every hub item (built-in mods left out), for "More by this author". */
function allHubItems(): Item[] {
  const out: Item[] = [];
  for (const kind of KINDS) for (const item of lists[kind] || []) if (!isEmbeddedMod(item)) out.push(item);
  return out;
}

function detailOptions(): DetailOptions {
  return {
    gameFound: !installed || !!installed.game,
    otherNames: (lists.maps || []).map((item) => item.name),
    moreByAuthor: (item) => moreByAuthor(allHubItems(), item, 6),
    onAuthor: (author) => {
      state = { ...state, author, kind: 'all', view: 'browse', show: 'all', q: '', tag: '', fav: false, status: 'any', col: '' };
      lastList = { ...state };
      closePanel(baseRoute(state));
    },
    onFavourite: (item, on) => {
      if (on) favs.add(itemKey(item)); else favs.delete(itemKey(item));
      render();
    },
    onPersonal: () => {
      readPersonal();
      render();
    },
    onChanged: (changed) => {
      // reload what is installed, then show the panel again with the new state
      clearCache();
      const token = generation;
      void Promise.all([fetchInstalled(true), fetchKind('mods', true), fetchKind('skins', true), fetchKind('maps', true), fetchKind(changed.kind, true)]).then(() => {
        if (token !== generation || !page) return;
        const fresh = lookup(changed.kind, changed.id);
        if (detail) detail.dispose();
        detail = fresh ? buildDetail(fresh, detailOptions()) : notFoundDetail(changed.kind, changed.id);
        page.setSidePanel(detail.element);
        render();
      });
    },
  };
}

async function showPanel(route: ParsedRoute, token: number): Promise<void> {
  if (!page) return;
  const kind = route.params.kind || '';
  const id = route.params.id || '';
  detail = loadingDetail();
  page.setSidePanel(detail.element);
  if (!(KINDS as string[]).includes(kind)) {
    detail = notFoundDetail(kind, id);
    page.setSidePanel(detail.element);
    return;
  }
  await Promise.all([fetchKind(kind as Kind, false), fetchInstalled(false), fetchKind('mods', false), fetchKind('skins', false), fetchKind('maps', false)]);
  if (token !== generation || !page) return;
  const item = lookup(kind, id);
  panelKey = kind + ':' + id;
  detail.dispose();
  detail = item ? buildDetail(item, detailOptions()) : notFoundDetail(kind, id);
  page.setSidePanel(detail.element);
  if (item) { recordRecent(item); renderRecent(); }
}

let unsubscribe: (() => void) | null = null;

/**
 * Once a card has focus (Tab to it), arrow keys move focus between cards and Home/End jump to the ends (#L10); Enter opens
 * the focused card (it is a link). Not while a panel or dialog is open.
 */
function moveCardFocus(event: KeyboardEvent): boolean {
  if (!listHost || !page || page.classList.contains('has-panel') || document.querySelector('.modal-overlay')) return false;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return false;
  const cards = Array.from(listHost.querySelectorAll<HTMLElement>('.card-grid .item-card'));
  if (cards.length === 0) return false;
  const active = document.activeElement as HTMLElement | null;
  const index = active ? cards.indexOf(active) : -1;
  if (index < 0) return false;
  // Columns: how many cards share the first row.
  const top = cards[0].getBoundingClientRect().top;
  let cols = 0;
  while (cols < cards.length && Math.abs(cards[cols].getBoundingClientRect().top - top) < 2) cols += 1;
  const next = gridStep(index, cards.length, cols, event.key);
  if (next === null) return false;
  event.preventDefault();
  cards[next].focus();
  cards[next].scrollIntoView({ block: 'nearest' });
  return true;
}

/** Esc empties the queue (unless a panel is open: Esc closes that first). */
function onQueueKey(event: KeyboardEvent): void {
  // J / K: the next or previous item of the list behind the open panel (C10).
  if ((event.key === 'j' || event.key === 'k' || event.key === 'J' || event.key === 'K') && page && page.classList.contains('has-panel')
    && !event.ctrlKey && !event.altKey && !event.metaKey && !event.defaultPrevented && !document.querySelector('.modal-overlay, .lightbox')) {
    const target = event.target as HTMLElement | null;
    if (!target?.closest?.('input, textarea, select, [contenteditable="true"]')) {
      const next = neighbourKey(shownItems.map(itemKey), panelKey, event.key);
      const item = next ? shownItems.find((entry) => itemKey(entry) === next) : undefined;
      if (item) { event.preventDefault(); go(itemRoute(item)); }
      return;
    }
  }
  // Number keys 1-6 switch Library tabs (#39), outside text fields, panels and dialogs.
  const tab = tabForKey(event.key, GROUP_IDS, { ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey });
  if (tab && page && !page.classList.contains('has-panel') && !document.querySelector('.modal-overlay') && !event.defaultPrevented) {
    const target = event.target as HTMLElement | null;
    if (!target?.closest?.('input, textarea, select, [contenteditable="true"]')) {
      event.preventDefault();
      chooseKind(tab);
      return;
    }
  }
  if (moveCardFocus(event)) return;
  if (event.key !== 'Escape' || queue.size === 0 || queueRunning || !page || page.classList.contains('has-panel')) return;
  if ((event.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
  clearQueue();
}

export const libraryPage: PageModule = {
  title: 'Library',

  async mount(el, route): Promise<void> {
    generation += 1;
    const token = generation;
    setItemBase('#/library');
    uploads = null;
    painted.clear();
    const store = safeStore();
    density = readChoice(store?.getItem(DENSITY_KEY), DENSITIES);
    layout = readChoice(store?.getItem(LAYOUT_KEY), LAYOUTS);
    favs = new Set(readList(store, FAV_KEY));
    readPersonal();
    if (!route.isPanel) panelKey = '';
    state = readState(route, lastList);
    // #/library?view=uploads&upload=1 (or upload=<repo url>) opens the Upload form: used by tools/snap.sh to photograph it.
    if (route.query.upload && state.view === 'uploads') {
      const repo = route.query.upload === '1' ? undefined : route.query.upload;
      void sessionReady().then(() => startUpload({ repo }));
    }
    if (!route.isPanel) {
      lastList = { ...state };
      // Old content links (#/maps, #/create ...) open here; show the Library address.
      if (route.path !== '/library') replace(baseRoute(state));
    }
    lists = emptyLists();
    errors = {};
    pending = new Set();
    installed = null;
    installedError = '';
    for (const kind of KINDS) lists[kind] = peekKind(kind);
    installed = peekInstalled();
    detail = null;
    unsubscribe?.();
    unsubscribe = onHubChange((change) => {
      // a background refresh finished with different data: take it and redraw
      if (!page) return;
      if ('kind' in change) lists[change.kind] = peekKind(change.kind);
      else installed = peekInstalled();
      schedule();
    });

    const close = () => closePanel(baseRoute(state));
    kindHost = h('div', { className: 'kind-host' });
    filtersHost = h('div', { className: 'filter-line' });
    actionsHost = h('div', { className: 'bar-actions' });
    // The kind tabs and the filter controls (count, sort, Export, Upload, Refresh) share one row.
    const bar = h('div', { className: 'library-bar' }, kindHost, filtersHost);
    page = pageTemplate({
      title: 'Library',
      subtitle: route.isPanel ? 'Item details' : 'Your maps, mods, skins, games and backgrounds, and more from the hub.',
      onPanelClose: close,
      tabs: bar,
    });
    summary = h('div', { className: 'library-summary' });
    listHost = h('div', { className: 'library-list' });
    recentHost = h('div', { className: 'library-recent', attrs: { role: 'navigation', 'aria-label': 'Recently viewed' } });
    recentHost.hidden = true;
    // A click on an author's name on a card filters to that author (#L6) instead of opening the card.
    listHost.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const name = target?.closest?.('.card-meta .author');
      const cell = name?.closest<HTMLElement>('.item-cell');
      if (!name || !cell || name.classList.contains('dim')) return;
      const item = shownItems.find((entry) => itemKey(entry) === cell.dataset.key);
      if (!item || !item.author) return;
      event.preventDefault();
      event.stopPropagation();
      state.author = item.author;
      syncRoute();
    });
    // Offline banner (C4): the hub can't be reached, so the lists are the last ones saved.
    const banner = h('div', { className: 'library-offline', attrs: { role: 'status' } });
    offlineHost = banner;
    banner.hidden = true;
    const paintOffline = (): void => {
      const status = hubStatus();
      banner.hidden = !status.offline;
      banner.textContent = status.offline ? offlineNote(status.lastOkAt, Date.now()) : '';
    };
    unsubscribeStatus?.();
    unsubscribeStatus = onHubStatus(paintOffline);
    paintOffline();
    page.content.appendChild(banner);
    page.content.appendChild(recentHost);
    page.content.appendChild(summary);
    queueBar = h('div', { className: 'queue-bar', attrs: { role: 'region', 'aria-label': 'Install queue' } });
    queueBar.hidden = true;
    page.content.appendChild(listHost);
    page.content.appendChild(queueBar);
    document.addEventListener('keydown', onQueueKey);
    el.appendChild(page);
    if (!route.isPanel) setSearchText(state.q);

    render();
    const load = loadAll(false);
    // An item panel counts as part of the page: it's ready once both the list and the panel have loaded.
    const panel = route.isPanel ? showPanel(route, token) : Promise.resolve();
    await Promise.race([Promise.all([load, panel]), new Promise((resolve) => window.setTimeout(resolve, 15000))]);
    if (token !== generation) return;
    render();
    perfRouteData();
    await imagesSettled(el, 8000);
  },

  unmount(): void {
    generation += 1;
    unsubscribe?.();
    unsubscribe = null;
    unsubscribeStatus?.();
    unsubscribeStatus = null;
    offlineHost = null;
    window.clearTimeout(renderTimer);
    renderTimer = 0;
    if (detail) detail.dispose();
    detail = null;
    uploads = null;
    setItemBase('#/library');
    painted.clear();
    document.removeEventListener('keydown', onQueueKey);
    queueBar = null;
    page = null;
    recentHost = null;
    shownItems = [];
    summary = null;
    listHost = null;
    filtersHost = null;
    kindHost = null;
    actionsHost = null;
  },

  saveState(): unknown {
    return { ...state };
  },

  restoreState(saved: unknown): void {
    if (!saved || typeof saved !== 'object' || !page) return;
    const value = saved as Partial<State>;
    state = {
      kind: typeof value.kind === 'string' && (GROUP_IDS as string[]).includes(value.kind) ? value.kind : state.kind,
      view: typeof value.view === 'string' ? value.view : state.view,
      show: typeof value.show === 'string' ? value.show : state.show,
      status: typeof value.status === 'string' ? readStatus(value.status) : state.status,
      sort: typeof value.sort === 'string' ? (value.sort as Sort) : state.sort,
      q: typeof value.q === 'string' ? value.q : state.q,
      fav: typeof value.fav === 'boolean' ? value.fav : state.fav,
      author: typeof value.author === 'string' ? value.author : state.author,
      tag: typeof value.tag === 'string' ? value.tag : state.tag,
      col: typeof value.col === 'string' ? value.col : state.col,
    };
    lastList = { ...state };
    setSearchText(state.q);
    render();
  },

  filter(query: string): void {
    state.q = query;
    syncRoute();
  },
};

