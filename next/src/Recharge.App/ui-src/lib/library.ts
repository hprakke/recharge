/** Pure Library logic: kinds, rows, colours, search, sort, install matching, updates. No DOM. */
import { slug } from '../util.js';
import { compareParsed, isNewer, parseVersion } from './version.js';
import { githubRepoUrl } from './sourceUrl.js';

export type Kind = 'maps' | 'mods' | 'skins' | 'backgrounds' | 'playlists' | 'games';
export const KINDS: Kind[] = ['maps', 'mods', 'skins', 'backgrounds', 'playlists', 'games'];
export const KIND_LABEL: Record<Kind, string> = {
  maps: 'Map',
  mods: 'Mod',
  skins: 'Skin',
  backgrounds: 'Background',
  playlists: 'Playlist',
  games: 'Game',
};
export type Status = 'installed' | 'update' | null;
export type Sort = 'new' | 'updated' | 'name' | 'author' | 'popular';
export const SORTS: Sort[] = ['new', 'updated', 'name', 'author', 'popular'];
export type Mode = 'discover' | 'installed' | 'updates';
export const MODES: Mode[] = ['discover', 'installed', 'updates'];

export interface InstalledRef {
  folder: string | null;
  version: string | null;
  revision: number | null;
  enabled: boolean | null;
  /** True when the folder was installed from this hub entry (its hub id record matches), so Update and Remove apply. */
  linked: boolean;
}

export interface Item {
  key: string;
  kind: Kind;
  id: string;
  name: string;
  author: string;
  color: string | null;
  /** Maps only: a display-only extra-authors credit line, or null. */
  credits: string | null;
  version: string;
  description: string;
  gallery: string[];
  createdAt: string;
  updatedAt: string;
  revision: number | null;
  modId: string | null;
  /** A map's stable content id (shared across its hub re-uploads); null for non-maps or when unknown. */
  mapUid: string | null;
  /** The mod's source code on GitHub (a clean https://github.com/owner/repo address), or null. */
  sourceUrl: string | null;
  /** True for installed items that have no hub row. */
  local: boolean;
  status: Status;
  installed: InstalledRef | null;
  size: number | null;
  type: string;
}

export interface InstalledMod { id: string; displayName: string; version: string; enabled: boolean; folder: string; hubId: string | null; revision: number | null }
export interface InstalledMap { folder: string; name: string; hubId: string | null; revision: number | null; uid: string | null }
export interface InstalledSkin { folder: string; name: string; hubId: string | null; revision: number | null }
/** A background or playlist folder in the app's own data. */
export interface InstalledContent { folder: string; name: string; hubId: string | null; revision: number | null }
export interface InstalledData {
  game: string | null;
  mods: InstalledMod[];
  maps: InstalledMap[];
  skins: InstalledSkin[];
  backgrounds: InstalledContent[];
  playlists: InstalledContent[];
}

export type Lists = Record<Kind, Item[] | null>;

const HEX = /^#[0-9a-fA-F]{6}$/;
const GRADIENT = /^linear-gradient\([#0-9a-fA-F%., ()a-z-]*\)$/;

/** Allow only a #rrggbb colour or a plain linear-gradient(...); anything else is null. */
export function validNameColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (HEX.test(text)) return text;
  if (text.length <= 300 && GRADIENT.test(text) && !/url|var\(|attr\(|image|expression|env\(/.test(text)) return text;
  return null;
}

export interface NameStyle {
  color?: string;
  background?: string;
  clip?: boolean;
}

export function nameStyle(color: string | null): NameStyle {
  const valid = validNameColor(color);
  if (!valid) return {};
  if (valid.startsWith('#')) return { color: valid };
  return { background: valid, clip: true };
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

/** Turn one hub row into an Item. */
export function rowToItem(kind: Kind, row: unknown): Item | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const id = str(r.id);
  if (!id) return null;
  const gallery = Array.isArray(r.gallery) ? r.gallery.filter((file) => typeof file === 'string') as string[] : [];
  const revision = typeof r.revision === 'number' && Number.isFinite(r.revision) ? r.revision : null;
  const author = str(r.author) || str(r.uploader);
  return {
    key: kind + ':' + id,
    kind,
    id,
    name: str(r.name) || id,
    author,
    color: validNameColor(r.uploader_name_color),
    credits: typeof r.credits === 'string' && r.credits.trim() ? r.credits.trim() : null,
    version: str(r.version),
    description: str(r.description),
    gallery,
    createdAt: str(r.createdAt),
    updatedAt: str(r.updatedAt),
    revision,
    modId: r.modId === null || r.modId === undefined ? null : str(r.modId),
    mapUid: typeof r.mapUid === 'string' ? r.mapUid : null,
    sourceUrl: githubRepoUrl(r.sourceUrl),
    local: false,
    status: null,
    installed: null,
    size: typeof r.size === 'number' ? r.size : null,
    type: str(r.type),
  };
}

export function rowsToItems(kind: Kind, json: unknown): Item[] {
  if (!Array.isArray(json)) throw new Error('unexpected response shape');
  const items: Item[] = [];
  for (const row of json) {
    const item = rowToItem(kind, row);
    if (item) items.push(item);
  }
  return items;
}

export function skinMatches(folder: string, name: string): boolean {
  return slug(name) === folder;
}

function installedRef(folder: string | null, version: string | null, revision: number | null, enabled: boolean | null, linked = false): InstalledRef {
  return { folder, version, revision, enabled, linked };
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Which hub entry each installed map folder was really installed from.
 * The link is the hub id recorded in the folder's hub.json at install time; never the map's uid or name.
 * One repair for the state the old app left behind: it installed a copy of a map (same uid) INTO the original's folder and
 * stamped the copy's hub id on it, so the folder claims hub entry H while the name it was installed under (hub.json name)
 * is another hub entry's name. When H's current name differs from the recorded name and another, unclaimed hub entry
 * carries exactly that name, the folder belongs to that entry instead, and H shows as not installed.
 * A genuine rename (no other entry has the old name) keeps its link.
 */
export function mapLinks(installed: InstalledData, hubMaps: Item[]): Map<InstalledMap, string | null> {
  const links = new Map<InstalledMap, string | null>();
  // An entry counts as claimed when a folder carries its id AND the name it currently has (so a stale claim doesn't block the repair).
  const claimed = new Set(installed.maps.filter((m) => {
    const row = m.hubId ? hubMaps.find((item) => item.id === m.hubId) : undefined;
    return m.hubId && (!row || !m.name || sameName(row.name, m.name));
  }).map((m) => m.hubId as string));
  for (const map of installed.maps) {
    let link = map.hubId;
    const row = link ? hubMaps.find((item) => item.id === link) : undefined;
    if (link && row && map.name && !sameName(row.name, map.name)) {
      const owner = hubMaps.find((item) => item.id !== link && sameName(item.name, map.name) && !claimed.has(item.id));
      if (owner) { link = owner.id; claimed.add(owner.id); }
    }
    // When the recorded hub id links to no current entry (a local install, or an
    // entry replaced by a hub re-upload), fall back to the map's stable content id:
    // a hub entry with the same mapUid is the same map. Prefer the one with the
    // matching name, else the newest.
    if ((!link || !hubMaps.some((item) => item.id === link)) && map.uid) {
      const byUid = hubMaps.filter((item) => item.mapUid && item.mapUid === map.uid);
      const pick = byUid.find((item) => map.name && sameName(item.name, map.name))
        || byUid.slice().sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];
      if (pick) link = pick.id;
    }
    links.set(map, link);
  }
  return links;
}

/** The installed folder for a hub map id, or undefined. With several claimants, the one whose recorded name matches wins. */
function installedMapFor(item: Item, installed: InstalledData, hubMaps: Item[]): InstalledMap | undefined {
  const links = mapLinks(installed, hubMaps.some((h) => h.id === item.id) ? hubMaps : [...hubMaps, item]);
  const mine = installed.maps.filter((map) => links.get(map) === item.id);
  return mine.find((map) => sameName(map.name, item.name)) || mine[0];
}

/** The installed counterpart of a hub item, or null. hubMaps is the whole hub map list (needed to tell apart a legacy collision). */
export function findInstalled(item: Item, installed: InstalledData | null, hubMaps: Item[] = []): InstalledRef | null {
  if (!installed) return null;
  if (item.kind === 'maps') {
    const found = installedMapFor(item, installed, hubMaps);
    return found ? installedRef(found.folder, null, found.revision, null, found.hubId === item.id) : null;
  }
  if (item.kind === 'mods') {
    const found = installed.mods.find((mod) => mod.hubId === item.id) || installed.mods.find((mod) => item.modId && mod.id === item.modId);
    return found ? installedRef(found.folder, found.version, found.revision, found.enabled, found.hubId === item.id) : null;
  }
  if (item.kind === 'skins') {
    // The hub id record is the link. A skin folder with no record at all (made by hand) is matched by its name's slug, for display only.
    const found = installed.skins.find((skin) => skin.hubId === item.id)
      || installed.skins.find((skin) => !skin.hubId && skinMatches(skin.folder, item.name));
    return found ? installedRef(found.folder, null, found.revision, null, found.hubId === item.id) : null;
  }
  if (item.kind === 'backgrounds' || item.kind === 'playlists') {
    const found = installed[item.kind].find((entry) => entry.hubId === item.id);
    return found ? installedRef(found.folder, null, found.revision, null, true) : null;
  }
  return null;
}

/** Whether the hub item is newer than the installed copy. */
export function statusOf(item: Item, ref: InstalledRef | null): Status {
  if (!ref) return null;
  if (item.kind === 'maps') {
    // As in the current app (autoupdate.js isNewerRevision): an install from before revisions existed, and a hub row
    // without one, both count as revision 1.
    const have = ref.revision === null ? 1 : ref.revision;
    const hub = item.revision === null ? 1 : item.revision;
    return hub > have ? 'update' : 'installed';
  }
  if (item.kind === 'mods') {
    const have = parseVersion(ref.version);
    const hub = parseVersion(item.version);
    const newerRevision = ref.revision !== null && item.revision !== null && item.revision > ref.revision;
    if (have && hub) {
      const order = compareParsed(hub, have);
      // A new revision can repackage the same version without downgrading a newer build.
      return order > 0 || (order === 0 && newerRevision) ? 'update' : 'installed';
    }
    if (newerRevision) return 'update';
    return ref.version && item.version && isNewer(item.version, ref.version) ? 'update' : 'installed';
  }
  // Skins, backgrounds, playlists: by revision, like maps; an unrecorded revision counts as 1.
  const have = ref.revision === null ? 1 : ref.revision;
  const hub = item.revision === null ? 1 : item.revision;
  return hub > have ? 'update' : 'installed';
}

/** The installed -> hub label for an update, by the same rule as statusOf: versions for mods (the revision when only it
 *  moved), revisions for everything else, an unrecorded revision counting as 1 (#43). */
export function updateLabel(item: Pick<Item, 'kind' | 'version' | 'revision'>, ref: InstalledRef | null): string {
  const rev = (r: number | null | undefined): number => (r === null || r === undefined ? 1 : r);
  if (item.kind === 'mods') {
    const sameVersion = !!ref?.version && ref.version === item.version;
    if (sameVersion && ref?.revision !== null && ref?.revision !== undefined && item.revision !== null && item.revision !== undefined)
      return 'Revision ' + ref.revision + ' → ' + item.revision;
    return (ref?.version || '?') + ' → ' + item.version;
  }
  return 'Revision ' + (ref ? rev(ref.revision) : '?') + ' → ' + rev(item.revision);
}

export interface ItemActions {
  /** Label of the main button: Install, Update or Installed (nothing to do). */
  main: 'Install' | 'Update' | 'Installed';
  /** The main button can be pressed (Install and Update are; Installed is not). */
  canInstall: boolean;
  /** Remove applies: the folder is linked to this hub entry by its hub id record. */
  canRemove: boolean;
  /** Why Install / Update is unavailable, for the tooltip. */
  reason: string;
}

/** What the detail panel offers for an item. Every kind except games can be installed, updated and removed. */
export function actionsOf(item: Item, gameFound: boolean): ItemActions {
  const main = item.status === 'update' ? 'Update' : item.status === 'installed' ? 'Installed' : 'Install';
  const inGame = item.kind === 'maps' || item.kind === 'mods' || item.kind === 'skins';
  const installable = item.kind !== 'games' && !item.local;
  if (!installable) return { main, canInstall: false, canRemove: false, reason: item.local ? 'Not on the hub' : 'Games are not installed here' };
  if (inGame && !gameFound) return { main, canInstall: false, canRemove: false, reason: 'IGTAP was not found. Set its location in Settings.' };
  return {
    main,
    canInstall: main !== 'Installed',
    canRemove: !!item.installed && item.installed.linked,
    reason: main === 'Installed' ? 'Already installed and up to date' : '',
  };
}

/** Hub items with their install status filled in. */
export function annotate(items: Item[], installed: InstalledData | null, hubMaps: Item[] = items): Item[] {
  return items.map((item) => {
    const ref = findInstalled(item, installed, hubMaps);
    return ref ? { ...item, installed: ref, status: statusOf(item, ref) } : item;
  });
}

function localItem(kind: Kind, id: string, name: string, version: string, ref: InstalledRef): Item {
  return {
    key: kind + ':' + id,
    kind,
    id,
    name,
    author: '',
    color: null,
    credits: null,
    version,
    description: '',
    gallery: [],
    createdAt: '',
    updatedAt: '',
    revision: ref.revision,
    modId: null,
    mapUid: null,
    sourceUrl: null,
    local: true,
    status: 'installed',
    installed: ref,
    size: null,
    type: '',
  };
}

/** Everything that is installed, merged with its hub row when there is one. */
/**
 * Mods Recharge has built in (Navigator, DOTnet, Skinmod): its loader does their jobs, so they are not offered or listed as mods.
 * The folders stay where they are (the maps and skins live inside them).
 */
export const EMBEDDED_MODS: readonly string[] = ['recharge.maps', 'recharge.multiplayer', 'recharge.customskins'];

export function isEmbeddedMod(item: Pick<Item, 'kind' | 'modId' | 'id'>): boolean {
  return item.kind === 'mods' && EMBEDDED_MODS.includes((item.modId || item.id).toLowerCase());
}

export function installedItems(installed: InstalledData | null, lists: Lists): Item[] {
  if (!installed) return [];
  const out: Item[] = [];
  const hub = (kind: Kind): Item[] => lists[kind] || [];

  for (const mod of installed.mods) {
    if (EMBEDDED_MODS.includes(mod.id.toLowerCase())) continue;
    const row = (mod.hubId ? hub('mods').find((item) => item.id === mod.hubId) : undefined) || hub('mods').find((item) => item.modId === mod.id);
    const ref = installedRef(mod.folder, mod.version, mod.revision, mod.enabled, !!row && mod.hubId === row.id);
    if (row) out.push({ ...row, installed: ref, status: statusOf(row, ref) });
    else out.push({ ...localItem('mods', mod.id, mod.displayName || mod.id, mod.version, ref), modId: mod.id });
  }
  const links = mapLinks(installed, hub('maps'));
  for (const map of installed.maps) {
    const linked = links.get(map);
    const row = linked ? hub('maps').find((item) => item.id === linked) : undefined;
    const ref = installedRef(map.folder, null, map.revision, null, !!row && map.hubId === row.id);
    if (row) out.push({ ...row, installed: ref, status: statusOf(row, ref) });
    else out.push(localItem('maps', map.folder, map.name || map.folder, '', ref));
  }
  for (const skin of installed.skins) {
    const row = (skin.hubId ? hub('skins').find((item) => item.id === skin.hubId) : undefined)
      || (!skin.hubId ? hub('skins').find((item) => skinMatches(skin.folder, item.name)) : undefined);
    const ref = installedRef(skin.folder, null, skin.revision, null, !!row && skin.hubId === row.id);
    if (row) out.push({ ...row, installed: ref, status: statusOf(row, ref) });
    else out.push(localItem('skins', skin.folder, skin.name || skin.folder, '', ref));
  }
  for (const kind of ['backgrounds', 'playlists'] as const) {
    for (const entry of installed[kind]) {
      const row = entry.hubId ? hub(kind).find((item) => item.id === entry.hubId) : undefined;
      const ref = installedRef(entry.folder, null, entry.revision, null, !!row);
      if (row) out.push({ ...row, installed: ref, status: statusOf(row, ref) });
      else out.push(localItem(kind, entry.folder, entry.name || entry.folder, '', ref));
    }
  }
  return out;
}

export function updatesOf(items: Item[]): Item[] {
  return items.filter((item) => item.status === 'update');
}

/** Case-insensitive; every word must appear in the name, author or description. */
export function matchesQuery(item: Pick<Item, 'name' | 'author' | 'description'>, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) return true;
  const haystack = (item.name + '\n' + item.author + '\n' + item.description).toLowerCase();
  return words.every((word) => haystack.includes(word));
}

function time(value: string): number {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function sortItems(items: Item[], sort: Sort): Item[] {
  const list = items.slice();
  if (sort === 'name') {
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  } else if (sort === 'author') {
    // Author A-Z, items without an author last; one author's items by name.
    list.sort((a, b) => (a.author ? 0 : 1) - (b.author ? 0 : 1)
      || a.author.localeCompare(b.author, undefined, { sensitivity: 'base' })
      || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  } else if (sort === 'new') {
    list.sort((a, b) => time(b.createdAt) - time(a.createdAt));
  } else {
    // 'updated', and 'popular' until the hub has popularity data.
    list.sort((a, b) => time(b.updatedAt || b.createdAt) - time(a.updatedAt || a.createdAt));
  }
  return list;
}

let itemBase = '#/library';

/** Where item cards open their panel: '#/library', or a sidebar content page such as '#/maps' while it is shown. */
export function setItemBase(base: string): void { itemBase = base; }

export function itemRoute(item: Pick<Item, 'kind' | 'id'>): string {
  return itemBase + '/item/' + item.kind + '/' + encodeURIComponent(item.id);
}

export const HUB_BASE = 'https://codecade.co.za/recharge';

export function imageUrl(kind: Kind, id: string, file: string): string {
  return HUB_BASE + '/api/' + kind + '/' + id + '/gallery/' + encodeURIComponent(file);
}

export function itemWebUrl(kind: Kind, id: string): string {
  return HUB_BASE + '/#/item/' + kind + '/' + id;
}

/** Counts per kind plus 'all', for a list of items. */
export function countByKind(items: Item[]): Record<Kind | 'all', number> {
  const counts: Record<string, number> = { all: items.length };
  for (const kind of KINDS) counts[kind] = 0;
  for (const item of items) counts[item.kind] += 1;
  return counts as Record<Kind | 'all', number>;
}

export function newestAcross(lists: Lists, n: number): Item[] {
  const all: Item[] = [];
  for (const kind of KINDS) {
    if (kind === 'games') continue;
    for (const item of lists[kind] || []) all.push(item);
  }
  return sortItems(all, 'new').slice(0, n);
}

/** The Library groups the home page summarises (#40), in Library tab order. Playlists count with backgrounds. */
export const SUMMARY_GROUPS = ['maps', 'mods', 'skins', 'backgrounds'] as const;
export type SummaryGroup = (typeof SUMMARY_GROUPS)[number];

/** How many installed items each Library group holds, for the home page's "Your library" card. */
export function installedCounts(mine: Array<Pick<Item, 'kind'>>): Record<SummaryGroup, number> {
  const counts: Record<SummaryGroup, number> = { maps: 0, mods: 0, skins: 0, backgrounds: 0 };
  for (const item of mine) {
    const group: SummaryGroup | null = item.kind === 'playlists' ? 'backgrounds' : (SUMMARY_GROUPS as readonly string[]).includes(item.kind) ? (item.kind as SummaryGroup) : null;
    if (group) counts[group] += 1;
  }
  return counts;
}

// ---- Home overnight: greeting, tips, hub stats, friends online, last played. Pure. ----

/** "Good morning", "Good afternoon", "Good evening" or (late at night) "Up late", with the name when signed in. */
export function greeting(hour: number, name?: string | null): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const part = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return name ? part + ', ' + name : part;
}

/** Short tips about Recharge features, one shown per day on the home page. */
export const TIPS: readonly string[] = [
  'Press Ctrl+P to open the command palette and jump anywhere.',
  'In the Library, number keys 1 to 6 switch tabs.',
  'Arrow keys move between Library cards; Enter opens one.',
  'Star an item to keep it in your Favourites filter.',
  'Tick the corner box on several cards to install, update or remove them in one go.',
  'Click an author\'s name on a card to see everything they made.',
  'Map descriptions can carry #tags: click one in the Library to filter by it.',
  'Amplifier maps can be edited together: start a co-editing room and share its code.',
  'Test a map straight from the Amplifier with Test in game.',
  'Play modded starts IGTAP with your mods; Play starts it vanilla.',
  'Surprise me in the Maps tab picks a random map for you.',
  'Press ? to see every keyboard shortcut.',
];

/** The same tip all day, a different one the next day. offset steps through the tips from there. */
export function tipOfDay(now: Date, tips: readonly string[] = TIPS, offset = 0): string {
  if (tips.length === 0) return '';
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
  return tips[(((day + offset) % tips.length) + tips.length) % tips.length];
}

/** How many maps, mods and skins the hub offers (built-in mods not counted); null for a kind that did not load. */
export function hubStats(lists: Pick<Lists, 'maps' | 'mods' | 'skins'>): { maps: number | null; mods: number | null; skins: number | null } {
  const count = (list: Item[] | null): number | null => (list ? list.filter((item) => !isEmbeddedMod(item)).length : null);
  return { maps: count(lists.maps), mods: count(lists.mods), skins: count(lists.skins) };
}

/** "120 maps · 31 mods · 48 skins", leaving out kinds that did not load; '' when none did. */
export function hubStatsLine(stats: { maps: number | null; mods: number | null; skins: number | null }): string {
  const part = (n: number | null, one: string, many: string): string => (n === null ? '' : n + ' ' + (n === 1 ? one : many));
  return [part(stats.maps, 'map', 'maps'), part(stats.mods, 'mod', 'mods'), part(stats.skins, 'skin', 'skins')].filter(Boolean).join(' · ');
}

const PRESENCE_ORDER: Record<string, number> = { lobby: 0, editing: 1, game: 2, online: 3 };

/** Friends who are not offline: joinable ones first (lobby, editing), then in game, then online; A-Z within. At most n. */
export function onlineFriends<T extends { username: string; state: string }>(friends: T[], n: number): T[] {
  return friends
    .filter((friend) => friend.state in PRESENCE_ORDER)
    .sort((a, b) => PRESENCE_ORDER[a.state] - PRESENCE_ORDER[b.state] || a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }))
    .slice(0, n);
}

export const LAST_PLAYED_KEY = 'recharge:home:lastPlayed';

/** The map last started from Recharge (its Library item and installed folder). */
export interface LastPlayed { kind: Kind; id: string; folder: string; name: string; at: number }

/** Reads the stored last-played record; anything malformed is null. */
export function parseLastPlayed(raw: string | null): LastPlayed | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || typeof v !== 'object') return null;
    if (v.kind !== 'maps' || typeof v.id !== 'string' || typeof v.folder !== 'string' || !v.folder || typeof v.name !== 'string') return null;
    return { kind: 'maps', id: v.id, folder: v.folder, name: v.name || v.folder, at: typeof v.at === 'number' ? v.at : 0 };
  } catch { return null; }
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", or '' for no time. */
export function timeAgo(at: number, now: number): string {
  if (!at) return '';
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? ' day ago' : ' days ago');
}

/** Home cards that can be hidden (and brought back). */
export const DISMISSABLE_CARDS = ['quick', 'tip', 'friends', 'lastPlayed'] as const;
export const HOME_HIDDEN_KEY = 'recharge:home:hidden';

// ---- Library + Home round 2 (C4-C6): offline note, what's new, map of the week. Pure. ----

/** The ISO 8601 week (Monday first; week 1 holds the year's first Thursday) of a date, by its local calendar day. */
export function isoWeek(date: Date): { year: number; week: number } {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday); // the Thursday of this week decides its year
  const year = day.getUTCFullYear();
  const week = Math.ceil(((day.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return { year, week };
}

/** FNV-1a: a small stable hash, so everyone sees the same pick for the same seed. */
function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** The map of the week: the same hub map all ISO week for everyone (picked by id order, so list order doesn't matter). */
export function featuredMap<T extends Pick<Item, 'id' | 'kind' | 'local'>>(maps: T[], now: Date): T | null {
  const pool = maps.filter((item) => item.kind === 'maps' && !item.local).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (pool.length === 0) return null;
  const { year, week } = isoWeek(now);
  return pool[hashText(year + '-W' + week) % pool.length];
}

/** The first n points of release notes for the home card: bullet lines when there are any, else the plain lines. */
export function whatsNewLines(notes: string, n: number): string[] {
  const lines = notes.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  const bullet = /^[-*•]\s+/;
  const bullets = lines.filter((line) => bullet.test(line)).map((line) => line.replace(bullet, '').trim());
  const picked = bullets.length > 0 ? bullets : lines.map((line) => line.replace(/^#+\s*/, '')).filter(Boolean);
  return picked.slice(0, Math.max(0, n));
}

/** The Library's offline banner: the hub can't be reached, so the lists shown are the last ones saved. */
export function offlineNote(lastOkAt: number, now: number): string {
  const when = timeAgo(lastOkAt, now);
  return "The hub can't be reached, so you're seeing the last lists saved" + (when ? ' (' + when + ')' : '') + '. Installing needs the hub.';
}

// ---- Home round 3 (J3, J4): personal stats and the daily map. Pure (the stores are passed in). ----

/** Seconds spent in Recharge (counted while the window is visible), kept on this computer only. */
export const USAGE_KEY = 'recharge:home:usageSeconds';
/** Today's daily-map rerolls: { day: 'YYYY-MM-DD', rolls: n }. */
export const DAILY_KEY = 'recharge:home:dailyMap';
export const USAGE_TICK_SECONDS = 60;

interface KeyStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** The stored usage seconds; junk or a missing value reads as 0. */
export function readUsage(store: KeyStore | null): number {
  const raw = store ? Number(store.getItem(USAGE_KEY)) : 0;
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

/** Adds seconds (only whole, positive ones, at most one tick's worth late: a sleeping PC does not count) and returns the total. */
export function addUsage(store: KeyStore | null, seconds: number): number {
  const total = readUsage(store) + Math.max(0, Math.min(Math.floor(seconds) || 0, USAGE_TICK_SECONDS * 2));
  try { store?.setItem(USAGE_KEY, String(total)); } catch { /* just not counted */ }
  return total;
}

/** "2.5 hours", "45 minutes", "under a minute". */
export function usageText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds) || 0);
  if (s < 60) return 'under a minute';
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute' : ' minutes');
  const hours = Math.round((s / 3600) * 10) / 10;
  return (hours % 1 === 0 ? hours.toFixed(0) : hours.toFixed(1)) + (hours === 1 ? ' hour' : ' hours');
}

/** The personal stats card (J3): installed items (built-in mods left out), maps marked played, time in Recharge. */
export interface PersonalStats { installed: number; mapsPlayed: number; seconds: number }
export function personalStats(mine: Array<Pick<Item, 'kind' | 'modId' | 'id'>> | null, playedKeys: string[], seconds: number): PersonalStats {
  return {
    installed: mine ? mine.filter((item) => !isEmbeddedMod(item)).length : -1,
    mapsPlayed: new Set(playedKeys.filter((key) => key.startsWith('maps:'))).size,
    seconds: Math.max(0, Math.floor(seconds) || 0),
  };
}

/** The local calendar day of a date, YYYY-MM-DD. */
export function localDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/** Today's reroll count: 0 on a new day or with nothing (or junk) stored. */
export function readRerolls(store: KeyStore | null, now: Date): number {
  try {
    const saved = JSON.parse((store && store.getItem(DAILY_KEY)) || 'null');
    if (saved && saved.day === localDay(now) && Number.isInteger(saved.rolls) && saved.rolls > 0) return saved.rolls;
  } catch { /* junk: none */ }
  return 0;
}

export function writeRerolls(store: KeyStore | null, now: Date, rolls: number): void {
  try { store?.setItem(DAILY_KEY, JSON.stringify({ day: localDay(now), rolls: Math.max(0, Math.floor(rolls)) })); } catch { /* not remembered */ }
}

/**
 * The daily map (J4): one hub map per local day, the same for everyone (by id order, so the list order doesn't matter);
 * each reroll steps to another map, and never back to the map of the week when there is a choice.
 */
export function dailyMap<T extends Pick<Item, 'id' | 'kind' | 'local'>>(maps: T[], now: Date, rolls = 0, avoid?: T | null): T | null {
  let pool = maps.filter((item) => item.kind === 'maps' && !item.local).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (avoid && pool.length > 1) pool = pool.filter((item) => item.id !== avoid.id);
  if (pool.length === 0) return null;
  const start = hashText('day-' + localDay(now)) % pool.length;
  return pool[(start + Math.max(0, Math.floor(rolls))) % pool.length];
}
