/** Small chat rules for Messages: search, typing text, reaction tooltips, timestamps, mutes, friends sorting, invites. DOM-free so the tests can import it. */
import type { Friend, Message, Reactions } from './model.js';

const norm = (s: string): string => s.trim().toLowerCase();

// ---- S1 search over the loaded thread ----

/** Messages whose text (or card name) holds every word of the query, ignoring case; newest first. Deleted ones never match. */
export function searchThread<T extends Message>(list: T[], query: string): T[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const out: T[] = [];
  for (const m of list) {
    if ((m.deletedAt || 0) > 0 || m.id <= 0) continue;
    const hay = (m.text + ' ' + (m.card ? m.card.name : '')).toLowerCase();
    if (terms.every((t) => hay.includes(t))) out.push(m);
  }
  return out.sort((a, b) => b.id - a.id);
}

/** Merge server search hits with local ones: one per id, newest first. */
export function mergeHits<T extends Message>(a: T[], b: T[]): T[] {
  const seen = new Map<number, T>();
  for (const m of a.concat(b)) if (m.id > 0 && !seen.has(m.id)) seen.set(m.id, m);
  return Array.from(seen.values()).sort((x, y) => y.id - x.id);
}

/** A one-line snippet around the first match, for the results list. */
export function hitSnippet(text: string, query: string, width = 80): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const first = query.toLowerCase().split(/\s+/).filter(Boolean)[0] || '';
  const at = first ? flat.toLowerCase().indexOf(first) : -1;
  if (flat.length <= width || at < 0) return flat.length <= width ? flat : flat.slice(0, width - 1) + '…';
  const start = Math.max(0, Math.min(at - Math.floor(width / 3), flat.length - width));
  return (start > 0 ? '…' : '') + flat.slice(start, start + width) + (start + width < flat.length ? '…' : '');
}

// ---- S3 who reacted ----

/** "You, Ann and Bob reacted with 👍". Names are the server's lower-case keys; `display` maps them to spellings when known. */
export function reactionTooltip(emoji: string, users: string[], me: string, display: (key: string) => string = (k) => k): string {
  const mine = users.some((u) => norm(u) === norm(me));
  const others = users.filter((u) => norm(u) !== norm(me)).map(display);
  const names = (mine ? ['You'] : []).concat(others);
  if (names.length === 0) return emoji;
  const shown = names.length > 10 ? names.slice(0, 10).concat((names.length - 10) + ' more') : names;
  const list = shown.length === 1 ? shown[0] : shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
  return list + ' reacted with ' + emoji;
}

// ---- S7 typing ----

export const TYPING_TTL_MS = 6000;
/** How often the composer repeats its typing ping while you keep typing. */
export const TYPING_PING_MS = 3000;

/** "Ann is typing…", "Ann and Bob are typing…", "Ann, Bob and Cid are typing…", "Several people are typing…", or ''. */
export function typingText(names: string[]): string {
  const n = names.length;
  if (n === 0) return '';
  if (n === 1) return names[0] + ' is typing…';
  if (n === 2) return names[0] + ' and ' + names[1] + ' are typing…';
  if (n === 3) return names[0] + ', ' + names[1] + ' and ' + names[2] + ' are typing…';
  return 'Several people are typing…';
}

/** Who is typing where: a ping keeps a name for TYPING_TTL_MS; their message (or leaving) clears it. */
export class TypingTracker {
  private rooms = new Map<string, Map<string, { name: string; until: number }>>();

  ping(convId: string, name: string, now: number = Date.now()): void {
    if (!convId || !name) return;
    let room = this.rooms.get(convId);
    if (!room) { room = new Map(); this.rooms.set(convId, room); }
    room.set(norm(name), { name, until: now + TYPING_TTL_MS });
  }

  stop(convId: string, name: string): void {
    this.rooms.get(convId)?.delete(norm(name));
  }

  /** Names typing in a conversation right now, in the order they started, never including `me`. */
  names(convId: string, me: string, now: number = Date.now()): string[] {
    const room = this.rooms.get(convId);
    if (!room) return [];
    const out: string[] = [];
    for (const [key, v] of Array.from(room.entries())) {
      if (v.until <= now) { room.delete(key); continue; }
      if (key !== norm(me)) out.push(v.name);
    }
    return out;
  }
}

/** Whether the composer should send a typing ping now: there's text, and the last ping is old enough. */
export function shouldPingTyping(text: string, lastPing: number, now: number = Date.now()): boolean {
  return text.trim().length > 0 && now - lastPing >= TYPING_PING_MS;
}

// ---- S11 / S19 timestamps ----

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number): string => String(n).padStart(2, '0');
const hm = (d: Date): string => two(d.getHours()) + ':' + two(d.getMinutes());
const dayStart = (ts: number): number => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** "just now", "5 min ago", "14:05" (earlier today), "Yesterday 14:05", "Monday 14:05" (this week), else "3 Mar 14:05" (+ year). */
export function relativeStamp(ts: number, now: number = Date.now()): string {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime()) || ts <= 0) return '';
  const ago = now - ts;
  if (ago < 45000) return 'just now';
  if (ago < 3600000) return Math.max(1, Math.round(ago / 60000)) + ' min ago';
  const days = Math.round((dayStart(now) - dayStart(ts)) / 86400000);
  if (days <= 0) return hm(d);
  if (days === 1) return 'Yesterday ' + hm(d);
  if (days < 7) return DAYS[d.getDay()] + ' ' + hm(d);
  const base = d.getDate() + ' ' + MONTHS[d.getMonth()];
  return (d.getFullYear() === new Date(now).getFullYear() ? base : base + ' ' + d.getFullYear()) + ' ' + hm(d);
}

/** "Thursday 11 December 2026, 14:05:09" — the hover text. */
export function fullDate(ts: number): string {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime()) || ts <= 0) return '';
  return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()]
    + ' ' + d.getFullYear() + ', ' + hm(d) + ':' + two(d.getSeconds());
}

/** The "(edited)" hover text. */
export function editedTitle(editedAt: number): string {
  return editedAt > 0 ? 'Edited ' + fullDate(editedAt) : '';
}

// ---- S9 first unread ----

/** The id of the first message from someone else after `readUpTo`, or 0 when nothing loaded is unread. */
export function firstUnreadId(list: Message[], readUpTo: number, me: string): number {
  for (const m of list) if (m.id > readUpTo && norm(m.from) !== norm(me)) return m.id;
  return 0;
}

/** Whether the first unread message may be older than what's loaded (so "jump" must load more first). */
export function unreadBeyondLoaded(list: Message[], readUpTo: number, hasMore: boolean): boolean {
  const oldest = list.find((m) => m.id > 0);
  return hasMore && !!oldest && oldest.id > readUpTo + 1;
}

// ---- S12 mutes (kept on this device) ----

export interface KeyStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem?(key: string): void }
export const MUTES_KEY = 'recharge.social.mutes';

/** Muted conversation ids, read from and written back to `store` (localStorage in the app). */
export class Mutes {
  private ids: Set<string>;
  private store: KeyStore | null;
  constructor(store: KeyStore | null) {
    this.store = store;
    this.ids = new Set();
    try {
      const raw = store ? JSON.parse(store.getItem(MUTES_KEY) || '[]') : [];
      if (Array.isArray(raw)) for (const id of raw) if (typeof id === 'string' && id) this.ids.add(id);
    } catch { /* a damaged list starts empty */ }
  }
  has(id: string): boolean { return this.ids.has(id); }
  set(id: string, on: boolean): void {
    if (!id) return;
    if (on) this.ids.add(id); else this.ids.delete(id);
    try { this.store?.setItem(MUTES_KEY, JSON.stringify(Array.from(this.ids))); } catch { /* storage full or off: mute lasts the session */ }
  }
  list(): string[] { return Array.from(this.ids); }
}

/** The badge count: unread messages in conversations that aren't muted. */
export function unmutedUnread(rows: Array<{ id: string; unread: number }>, muted: (id: string) => boolean): number {
  let n = 0;
  for (const r of rows) if (!muted(r.id)) n += Math.max(0, r.unread || 0);
  return n;
}

// ---- S16 friends ----

export type FriendSort = 'status' | 'name' | 'recent';

/** Friends in the chosen order (online first / A-Z / newest friends), optionally only those online. */
export function sortFriends(friends: Friend[], sort: FriendSort, onlineOnly = false): Friend[] {
  const list = onlineOnly ? friends.filter((f) => f.state !== 'offline') : friends.slice();
  const byName = (a: Friend, b: Friend): number => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' });
  if (sort === 'name') return list.sort(byName);
  if (sort === 'recent') return list.sort((a, b) => b.since - a.since || byName(a, b));
  return list.sort((a, b) => Number(b.state !== 'offline') - Number(a.state !== 'offline') || byName(a, b));
}

// ---- K8 friend groups ----

export type FriendGroupKey = 'playing' | 'online' | 'offline';
export interface FriendGroup { key: FriendGroupKey; label: string; friends: Friend[] }

/** Which group a friend sits in: in a game or lobby is Playing, anything else that isn't offline is Online. */
export function friendGroupOf(f: Friend): FriendGroupKey {
  if (f.state === 'game' || f.state === 'lobby') return 'playing';
  return f.state === 'offline' ? 'offline' : 'online';
}

/** K8: friends grouped Playing / Online / Offline (empty groups left out), each in the chosen order. */
export function groupFriends(friends: Friend[], sort: FriendSort, onlineOnly = false): FriendGroup[] {
  const sorted = sortFriends(friends, sort, onlineOnly);
  const groups: FriendGroup[] = [
    { key: 'playing', label: 'Playing', friends: [] },
    { key: 'online', label: 'Online', friends: [] },
    { key: 'offline', label: 'Offline', friends: [] },
  ];
  for (const f of sorted) groups.find((g) => g.key === friendGroupOf(f))!.friends.push(f);
  return groups.filter((g) => g.friends.length > 0);
}

// ---- V4 / S4 / S13 / V9 labels ----

export function memberCountLabel(n: number): string {
  const v = Math.max(0, Math.floor(n) || 0);
  return v + (v === 1 ? ' member' : ' members');
}

/** "Slow mode: 30 s", "5 min", "1 h". */
export function durationLabel(seconds: number): string {
  if (seconds <= 0) return 'off';
  if (seconds < 60) return seconds + ' s';
  if (seconds < 3600) return Math.round(seconds / 60) + ' min';
  return Math.round(seconds / 3600) + ' h';
}

export const SLOW_MODE_CHOICES = [0, 5, 10, 30, 60, 300, 900, 3600, 21600];
export const INVITE_EXPIRY_CHOICES: Array<{ value: number; label: string }> = [
  { value: 1800, label: '30 minutes' }, { value: 3600, label: '1 hour' }, { value: 21600, label: '6 hours' },
  { value: 43200, label: '12 hours' }, { value: 86400, label: '1 day' }, { value: 604800, label: '7 days' }, { value: 0, label: 'Never' },
];
export const INVITE_USE_CHOICES: Array<{ value: number; label: string }> = [
  { value: 0, label: 'No limit' }, { value: 1, label: '1 use' }, { value: 5, label: '5 uses' }, { value: 10, label: '10 uses' },
  { value: 25, label: '25 uses' }, { value: 50, label: '50 uses' }, { value: 100, label: '100 uses' },
];

export interface Invite { code: string; serverId: string; by: string; created: number; expires: number; maxUses: number; uses: number }

/** "3 of 10 uses · expires in 5 h", "2 uses · never expires". */
export function inviteSummary(inv: Invite, now: number = Date.now()): string {
  const uses = inv.maxUses > 0 ? inv.uses + ' of ' + inv.maxUses + ' uses' : inv.uses + (inv.uses === 1 ? ' use' : ' uses');
  if (!inv.expires) return uses + ' · never expires';
  const left = Math.max(0, Math.round((inv.expires - now) / 1000));
  return uses + ' · ' + (left <= 0 ? 'expired' : 'expires in ' + durationLabel(left));
}

/** An invite code from what someone pasted: the bare code, or text that ends with it. */
export function parseInviteCode(raw: string): string {
  const m = /([a-hj-km-np-z2-9]{8})\s*$/i.exec(raw.trim());
  return m ? m[1].toLowerCase() : '';
}

// ---- S18 moderation log ----

export const MOD_LOG_ACTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All actions' }, { value: 'warn', label: 'Warnings' }, { value: 'timeout', label: 'Timeouts' },
  { value: 'untimeout', label: 'Timeouts lifted' }, { value: 'kick', label: 'Kicks' }, { value: 'ban', label: 'Bans' },
  { value: 'unban', label: 'Unbans' }, { value: 'delete', label: 'Deleted messages' }, { value: 'purge', label: 'Bulk deletes' },
  { value: 'pin', label: 'Pins' }, { value: 'unpin', label: 'Unpins' }, { value: 'slowmode', label: 'Slow mode' }, { value: 'filter', label: 'Word filter' },
];

export function filterModLog<T extends { action: string }>(log: T[], action: string): T[] {
  return action ? log.filter((e) => e.action === action) : log;
}

/** One-line description of a word list for the settings field: "darn, heck it". */
export function parseFilterWords(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\n,]/)) {
    const w = part.trim().toLowerCase();
    if (w && !out.includes(w)) out.push(w);
  }
  return out;
}
