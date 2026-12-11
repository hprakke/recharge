/** Round 2 chat helpers: recent emoji (E1), reply jumps (E2), code blocks (E3), hub item links (E4), polls (E5), events (E6),
 * private notes (E7), custom status (E9) and folded categories (E10). DOM-free so the tests can import it. */
import type { KeyStore } from './chatTools.js';

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
function text(value: unknown): string { return typeof value === 'string' ? value : ''; }
function num(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0; }
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

function readJson(store: KeyStore | null, key: string): unknown {
  try { return store ? JSON.parse(store.getItem(key) || 'null') : null; } catch { return null; }
}
function writeJson(store: KeyStore | null, key: string, value: unknown): void {
  try { store?.setItem(key, JSON.stringify(value)); } catch { /* storage full or off: kept for the session */ }
}

// ---- E1 recently used emoji ----

export const RECENT_EMOJI_KEY = 'recharge.social.recentEmoji';
export const RECENT_EMOJI_MAX = 16;

/** The emoji (or :shortcode:) picked most recently first, without repeats, kept on this device. */
export class RecentEmojis {
  private items: string[];
  private store: KeyStore | null;
  constructor(store: KeyStore | null) {
    this.store = store;
    this.items = list(readJson(store, RECENT_EMOJI_KEY)).filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 40).slice(0, RECENT_EMOJI_MAX);
  }
  list(): string[] { return this.items.slice(); }
  add(value: string): void {
    if (!value || value.length > 40) return;
    this.items = [value, ...this.items.filter((v) => v !== value)].slice(0, RECENT_EMOJI_MAX);
    writeJson(this.store, RECENT_EMOJI_KEY, this.items);
  }
}

// ---- E2 reply jumps ----

/** Where the original of a reply is: on screen, further back (load older pages first) or gone (not in the history). */
export function replyTarget(loadedIds: number[], id: number, hasMore: boolean): 'here' | 'older' | 'gone' {
  if (loadedIds.includes(id)) return 'here';
  const oldest = loadedIds.filter((x) => x > 0).reduce((a, b) => Math.min(a, b), Infinity);
  return hasMore && id < oldest ? 'older' : 'gone';
}

// ---- E3 code blocks ----

export type TextPart = { kind: 'text'; text: string } | { kind: 'code'; text: string; lang: string };

/** Split message text into plain runs and ```fenced``` code blocks (an optional language word after the opening fence). */
export function splitCodeBlocks(value: string): TextPart[] {
  const parts: TextPart[] = [];
  const re = /```([A-Za-z0-9_+-]{0,20})(?:\n)?([\s\S]*?)```/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    const body = m[2] ?? '';
    // "```js\ncode```": js is the language; "```code```" on one line: the word is the code itself.
    const hasNewline = m[0].startsWith('```' + m[1] + '\n');
    const lang = hasNewline ? m[1] : '';
    const code = (hasNewline ? body : m[1] + body).replace(/\n$/, '');
    if (code.trim() === '') continue;   // an empty fence stays literal text
    if (m.index > at) parts.push({ kind: 'text', text: value.slice(at, m.index).replace(/\n$/, '') });
    parts.push({ kind: 'code', text: code, lang });
    at = m.index + m[0].length;
    if (value[at] === '\n') at++;
  }
  if (at < value.length) parts.push({ kind: 'text', text: value.slice(at) });
  return parts.filter((p) => p.kind === 'code' || p.text.length > 0);
}

// ---- E4 hub item links ----

export const HUB_KINDS = ['maps', 'mods', 'skins', 'backgrounds', 'playlists', 'games'];
export interface HubLink { kind: string; id: string; url: string }

/** Hub item pages ("https://codecade.co.za/recharge/#/item/maps/<id>", what the Library's Copy link gives) found in a message, at most `max`. */
export function findHubLinks(value: string, max = 3): HubLink[] {
  const out: HubLink[] = [];
  const re = /https?:\/\/(?:www\.)?codecade\.co\.za\/recharge\/?#\/item\/([a-z]+)\/([A-Za-z0-9._%-]{1,96})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null && out.length < max) {
    const kind = m[1];
    let id = m[2].replace(/[.]+$/, '');
    try { id = decodeURIComponent(id); } catch { continue; }
    if (!HUB_KINDS.includes(kind) || !id || id.includes('/')) continue;
    if (out.some((l) => l.kind === kind && l.id === id)) continue;
    out.push({ kind, id, url: m[0] });
  }
  return out;
}

// ---- E5 polls ----

export const POLL_MAX_OPTIONS = 10;
export interface PollOption { text: string; votes: number; voters: string[] }
export interface Poll { question: string; options: PollOption[]; total: number; mine: number }

export function normalizePoll(raw: unknown): Poll | null {
  const o = obj(raw);
  const question = text(o.question);
  const options = list(o.options).map((x) => {
    const p = obj(x);
    return { text: text(p.text), votes: Math.max(0, Math.floor(num(p.votes))), voters: list(p.voters).map(text).filter(Boolean) };
  }).filter((p) => p.text);
  if (!question || options.length < 2) return null;
  const mine = Math.floor(num(o.mine));
  return { question, options, total: Math.max(0, Math.floor(num(o.total))), mine: o.mine === undefined || mine < 0 || mine >= options.length ? -1 : mine };
}

/** Why a poll can't be posted, or null. Blank options are ignored. */
export function validatePoll(question: string, options: string[]): string | null {
  if (!question.trim()) return 'Ask a question first.';
  if (question.trim().length > 200) return 'The question is 200 characters at most.';
  const filled = options.map((o) => o.trim()).filter(Boolean);
  if (filled.length < 2) return 'Give at least two options.';
  if (filled.length > POLL_MAX_OPTIONS) return 'A poll has ' + POLL_MAX_OPTIONS + ' options at most.';
  if (filled.some((o) => o.length > 80)) return 'Options are 80 characters at most.';
  if (new Set(filled.map((o) => o.toLowerCase())).size !== filled.length) return 'Two options are the same.';
  return null;
}

/** Whole-number percentages per option (0 when nobody voted). */
export function pollPercents(poll: Poll): number[] {
  return poll.options.map((o) => (poll.total > 0 ? Math.round((o.votes * 100) / poll.total) : 0));
}

/** What clicking an option sends: the option, or -1 to take back the vote you already gave it. */
export function voteFor(poll: Poll, index: number): number {
  return poll.mine === index ? -1 : index;
}

/** "3 votes" / "1 vote". */
export function voteCount(n: number): string {
  return n + (n === 1 ? ' vote' : ' votes');
}

// ---- E6 events ----

export type Rsvp = 'going' | 'maybe' | '';
export interface ServerEvent { id: string; title: string; description: string; start: number; by: string; going: string[]; maybe: string[]; mine: Rsvp }

export function normalizeEvent(raw: unknown): ServerEvent | null {
  const o = obj(raw);
  const id = text(o.id);
  const start = num(o.start);
  if (!id || !text(o.title) || start <= 0) return null;
  const mine = o.mine === 'going' || o.mine === 'maybe' ? o.mine : '';
  return { id, title: text(o.title), description: text(o.description), start, by: text(o.by), going: list(o.going).map(text).filter(Boolean), maybe: list(o.maybe).map(text).filter(Boolean), mine };
}

export function normalizeEvents(raw: unknown): ServerEvent[] {
  return list(raw).map(normalizeEvent).filter((e): e is ServerEvent => e !== null).sort((a, b) => a.start - b.start);
}

/** "Happening now", "Today 18:00", "Tomorrow 09:30", "Sat 14 Dec 20:00". */
export function eventWhen(start: number, now: number = Date.now()): string {
  const d = new Date(start);
  if (!Number.isFinite(d.getTime())) return '';
  if (start <= now) return 'Happening now';
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const day = (t: number): number => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  const diff = Math.round((day(start) - day(now)) / 86400000);
  if (diff === 0) return 'Today ' + hm;
  if (diff === 1) return 'Tomorrow ' + hm;
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate() + ' '
    + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + hm;
}

/** A datetime-local input value ("2026-12-13T18:30") to unix ms in local time, or 0. */
export function parseLocalDateTime(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return 0;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isFinite(d.getTime()) && d.getMonth() === Number(m[2]) - 1 ? d.getTime() : 0;
}

/** Why an event can't be added, or null. */
export function validateEvent(title: string, start: number, now: number = Date.now()): string | null {
  if (!title.trim()) return 'Give the event a title.';
  if (title.trim().length > 100) return 'The title is 100 characters at most.';
  if (!start) return 'Pick a date and time.';
  if (start < now - 60000) return 'That time has already passed.';
  if (start > now + 366 * 86400000) return 'Events can be planned up to a year ahead.';
  return null;
}

// ---- E7 private notes ----

export const NOTES_KEY = 'recharge.social.notes';
export const NOTE_MAX = 1000;

/** Private notes about people, by lower-case username, kept on this device only. */
export class Notes {
  private map: Record<string, string>;
  private store: KeyStore | null;
  constructor(store: KeyStore | null) {
    this.store = store;
    this.map = Object.create(null) as Record<string, string>;
    for (const [k, v] of Object.entries(obj(readJson(store, NOTES_KEY)))) if (typeof v === 'string' && v) this.map[k] = v.slice(0, NOTE_MAX);
  }
  get(user: string): string { return this.map[user.trim().toLowerCase()] || ''; }
  set(user: string, note: string): void {
    const key = user.trim().toLowerCase();
    if (!key) return;
    const value = note.trim().slice(0, NOTE_MAX);
    if (value) this.map[key] = value; else delete this.map[key];
    writeJson(this.store, NOTES_KEY, this.map);
  }
}

// ---- E9 custom status ----

export const STATUS_MAX = 80;
export const STATUS_EXPIRY_CHOICES: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Don’t clear' },
  { value: 30 * 60, label: '30 minutes' },
  { value: 60 * 60, label: '1 hour' },
  { value: 4 * 60 * 60, label: '4 hours' },
  { value: 24 * 60 * 60, label: 'Today (24 hours)' },
  { value: 7 * 24 * 60 * 60, label: 'This week' },
];

/** The status to show, or '' once it ran out (`until` 0 never runs out). */
export function liveStatus(status: string, until: number, now: number = Date.now()): string {
  if (!status) return '';
  return until > 0 && until <= now ? '' : status;
}

// ---- E10 folded channel categories ----

export const FOLDED_KEY = 'recharge.social.foldedCategories';

/** Which channel categories are folded, per server, kept on this device. Keys look like "serverId:categoryId:kind". */
export class FoldedCategories {
  private keys: Set<string>;
  private store: KeyStore | null;
  constructor(store: KeyStore | null) {
    this.store = store;
    this.keys = new Set(list(readJson(store, FOLDED_KEY)).filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 200));
  }
  has(key: string): boolean { return this.keys.has(key); }
  toggle(key: string): boolean {
    const folded = !this.keys.has(key);
    if (folded) this.keys.add(key); else this.keys.delete(key);
    writeJson(this.store, FOLDED_KEY, Array.from(this.keys));
    return folded;
  }
}

// ---- K7 server welcome message ----

export const WELCOME_SEEN_KEY = 'recharge.social.welcomeSeen';
export const WELCOME_MAX = 1000;
/** A join older than this doesn't pop the welcome up any more (it's still in the server's menu). */
export const WELCOME_FRESH_MS = 14 * 24 * 60 * 60 * 1000;

/** Which joins have already shown their welcome on this device: server id -> the join time it was shown for. */
export class WelcomeSeen {
  private seen: Record<string, number>;
  private store: KeyStore | null;
  constructor(store: KeyStore | null) {
    this.store = store;
    this.seen = {};
    for (const [k, v] of Object.entries(obj(readJson(store, WELCOME_SEEN_KEY)))) if (num(v) > 0) this.seen[k] = num(v);
  }
  has(serverId: string, joinedAt: number): boolean { return this.seen[serverId] === joinedAt; }
  mark(serverId: string, joinedAt: number): void {
    this.seen[serverId] = joinedAt;
    writeJson(this.store, WELCOME_SEEN_KEY, this.seen);
  }
}

/** The first server whose welcome should pop up now: it has one, I joined it recently, and this join hasn't shown it yet. */
export function welcomeDue<T extends { id: string; welcome?: string; joinedAt?: number }>(servers: T[], seen: WelcomeSeen, now: number = Date.now()): T | null {
  for (const s of servers) {
    const at = s.joinedAt || 0;
    if (!s.welcome || at <= 0 || now - at > WELCOME_FRESH_MS || seen.has(s.id, at)) continue;
    return s;
  }
  return null;
}

/** localStorage when the app has it (null in tests and when storage is off). */
export function deviceStore(): KeyStore | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}
