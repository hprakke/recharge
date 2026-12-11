/** Talking to the social server. Every request goes through the app, which adds the hub session token. */
import { call } from '../bridge.js';
import { normalizeCategory, normalizeChannel, normalizeMessage, normalizeRole, normalizeServer, normalizeServers, type Category, type Channel, type Message, type Role, type Server } from './model.js';
import type { Invite } from './chatTools.js';
import { normalizeEvent, normalizePoll, type Poll, type ServerEvent } from './chatExtras.js';

export class SocialError extends Error {
  status: number;
  /** V1: seconds to wait before trying again (rate limits, slow mode); 0 when the server gave none. */
  retryAfter: number;
  constructor(status: number, message: string, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** "Slow down (try again in 4 s)": the server's words plus how long to wait, rounded up to whole seconds. */
export function withRetry(message: string, retryAfter: unknown): string {
  if (typeof retryAfter !== 'number' || !Number.isFinite(retryAfter) || retryAfter <= 0) return message;
  if (/try again in \d+ s/.test(message)) return message;
  return message + ' (try again in ' + Math.max(1, Math.ceil(retryAfter)) + ' s)';
}

function retryOf(body: string): number {
  try {
    const json = JSON.parse(body) as { retry_after?: unknown };
    return typeof json.retry_after === 'number' && json.retry_after > 0 ? json.retry_after : 0;
  } catch { return 0; }
}

interface Reply { status: number; body: string }

function messageOf(status: number, body: string): string {
  try {
    const json = JSON.parse(body) as { error?: unknown; retry_after?: unknown };
    if (typeof json.error === 'string' && json.error) {
      if (status === 429) return withRetry(json.error, json.retry_after);
      return json.error;
    }
  } catch {
    /* not JSON */
  }
  if (status === 401) return 'You are not logged in.';
  if (status === 404) return 'That was not found.';
  return 'The social server answered ' + status + '.';
}

/** A JSON request. Throws SocialError with the server's own message for any non-2xx answer. */
export async function socialJson<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await call<Reply>('social.request', body === undefined ? { method, path } : { method, path, body });
  if (reply.status < 200 || reply.status >= 300) throw new SocialError(reply.status, messageOf(reply.status, reply.body), retryOf(reply.body));
  if (!reply.body) return {} as T;
  try {
    return JSON.parse(reply.body) as T;
  } catch {
    throw new SocialError(reply.status, 'The social server sent something unreadable.');
  }
}

export function userPath(name: string): string {
  return encodeURIComponent(name);
}

let socialBase = '';
/** A full, WebView-loadable URL for a public social media path (attachments, group avatars, custom emoji). */
export function socialMediaSrc(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  if (/^(https?:|blob:|data:)/.test(pathOrUrl)) return pathOrUrl;
  return socialBase + (pathOrUrl.startsWith('/') ? pathOrUrl : '/' + pathOrUrl);
}
export async function loadSocialBase(): Promise<void> {
  try { const r = await call<{ base?: string }>('social.base'); if (r && typeof r.base === 'string' && r.base) socialBase = r.base.replace(/\/+$/, ''); } catch { /* keep relative */ }
}


/** Toggle an emoji reaction on one message. The pushed `reaction` event carries the authoritative map. */
export function react(convKey: string, messageId: number, emoji: string): Promise<void> {
  return socialJson('POST', '/api/conversations/' + userPath(convKey) + '/messages/' + messageId + '/react', { emoji }).then(() => undefined);
}

/** Edit your own message text. The pushed `edit` event carries the authoritative text/time. */
export function editMessage(convKey: string, messageId: number, text: string): Promise<void> {
  return socialJson('PATCH', '/api/conversations/' + userPath(convKey) + '/messages/' + messageId, { text }).then(() => undefined);
}

/** Delete your own message (kept as a tombstone). The pushed `delete` event carries the authoritative time. */
export function deleteMessage(convKey: string, messageId: number): Promise<void> {
  return socialJson('DELETE', '/api/conversations/' + userPath(convKey) + '/messages/' + messageId).then(() => undefined);
}

/** Change a group's name, colour and/or avatar (any member may). Avatar is a media filename from uploadChatMedia. */
export function setGroupProfile(convId: string, patch: { name?: string; color?: string; avatar?: string }): Promise<void> {
  return socialJson('PATCH', '/api/conversations/' + userPath(convId) + '/profile', patch).then(() => undefined);
}

// ---- servers and text channels ----
const serverPath = (id: string): string => '/api/servers/' + userPath(id);

function one<T>(raw: unknown, read: (value: unknown) => T | null): T {
  const value = read(raw);
  if (!value) throw new SocialError(0, 'The social server sent something unreadable.');
  return value;
}

export function listServers(): Promise<Server[]> {
  return socialJson<unknown>('GET', '/api/servers').then(normalizeServers);
}

export function createServer(name: string): Promise<Server> {
  return socialJson<unknown>('POST', '/api/servers', { name }).then((raw) => one(raw, normalizeServer));
}

export function createChannel(serverId: string, name: string, kind?: 'text' | 'voice' | 'announcement', categoryId?: string): Promise<Channel> {
  const body: Record<string, unknown> = { name };
  if (kind) body.kind = kind;
  if (categoryId) body.categoryId = categoryId;
  return socialJson<unknown>('POST', serverPath(serverId) + '/channels', body).then((raw) => one(raw, normalizeChannel));
}

/** Channel edit; omitted fields are left alone by the server. categoryId: "" moves it to uncategorised. slowMode is a moderator setting, the rest need an admin. */
export function renameChannel(serverId: string, channelId: string, patch: { name?: string; topic?: string; position?: number; categoryId?: string; slowMode?: number; announce?: boolean }): Promise<Channel> {
  return socialJson<unknown>('PATCH', serverPath(serverId) + '/channels/' + userPath(channelId), patch).then((raw) => one(raw, normalizeChannel));
}

export function deleteChannel(serverId: string, channelId: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/channels/' + userPath(channelId)).then(() => undefined);
}

/** K7: the owner sets the welcome message new members see; "" clears it. */
export function setWelcome(serverId: string, text: string): Promise<string> {
  return socialJson<{ welcome?: unknown }>('PUT', serverPath(serverId) + '/welcome', { text }).then((r) => (typeof r?.welcome === 'string' ? r.welcome : ''));
}

/** Change a server's name (owner or admin). */
export function renameServer(serverId: string, name: string): Promise<Server> {
  return socialJson<unknown>('PATCH', serverPath(serverId), { name }).then((raw) => one(raw, normalizeServer));
}

// ---- categories ----
export function createCategory(serverId: string, name: string): Promise<Category> {
  return socialJson<unknown>('POST', serverPath(serverId) + '/categories', { name }).then((raw) => one(raw, normalizeCategory));
}
export function updateCategory(serverId: string, categoryId: string, patch: { name?: string; position?: number }): Promise<Category> {
  return socialJson<unknown>('PATCH', serverPath(serverId) + '/categories/' + userPath(categoryId), patch).then((raw) => one(raw, normalizeCategory));
}
export function deleteCategory(serverId: string, categoryId: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/categories/' + userPath(categoryId)).then(() => undefined);
}

// ---- roles ----
export function createRole(serverId: string, name: string, color: string, admin: boolean, moderator = false): Promise<Role> {
  return socialJson<unknown>('POST', serverPath(serverId) + '/roles', { name, color, admin, moderator }).then((raw) => one(raw, normalizeRole));
}
export function updateRole(serverId: string, roleId: string, patch: { name?: string; color?: string; admin?: boolean; moderator?: boolean; position?: number }): Promise<Role> {
  return socialJson<unknown>('PATCH', serverPath(serverId) + '/roles/' + userPath(roleId), patch).then((raw) => one(raw, normalizeRole));
}
export function deleteRole(serverId: string, roleId: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/roles/' + userPath(roleId)).then(() => undefined);
}
// ---- moderation (#27) ----
export type ModAction = 'kick' | 'ban' | 'unban' | 'timeout' | 'warn' | 'purge';
/** `count` is for purge: how many of their newest messages to delete. Resolves with what the server says (purge: `removed`). */
export function moderate(serverId: string, action: ModAction, username: string, reason = '', minutes = 0, count = 0): Promise<{ removed?: number }> {
  return socialJson<{ removed?: number }>('POST', serverPath(serverId) + '/moderation', { action, username, reason, minutes, count });
}
export interface ModLogEntry { id: string; action: string; target: string; by: string; reason: string; until: number; ts: number }
export interface ModerationLog { log: ModLogEntry[]; bans: Array<{ username: string; reason: string }> }
export function moderationLog(serverId: string, action = ''): Promise<ModerationLog> {
  return socialJson<ModerationLog>('GET', serverPath(serverId) + '/moderation' + (action ? '?action=' + encodeURIComponent(action) : '')).then((r) => ({ log: Array.isArray(r?.log) ? r.log : [], bans: Array.isArray(r?.bans) ? r.bans : [] }));
}
/** S5: the server's word filter (moderators). */
export function setWordFilter(serverId: string, words: string[], mode: 'block' | 'mask'): Promise<void> {
  return socialJson('PUT', serverPath(serverId) + '/filter', { words, mode }).then(() => undefined);
}

// ---- invites (S13, V9) ----
export function createInvite(serverId: string, expiresIn: number, maxUses: number): Promise<Invite> {
  return socialJson<Invite>('POST', serverPath(serverId) + '/invites', { expiresIn, maxUses });
}
export function listInvites(serverId: string): Promise<Invite[]> {
  return socialJson<{ invites?: Invite[] }>('GET', serverPath(serverId) + '/invites').then((r) => (Array.isArray(r?.invites) ? r.invites : []));
}
export function revokeInvite(serverId: string, code: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/invites/' + encodeURIComponent(code)).then(() => undefined);
}
export interface InvitePreview { code: string; serverId: string; name: string; memberCount: number; member: boolean; expires: number }
export function previewInvite(code: string): Promise<InvitePreview> {
  return socialJson<InvitePreview>('GET', '/api/invites/' + encodeURIComponent(code));
}
export function joinInvite(code: string): Promise<Server> {
  return socialJson<unknown>('POST', '/api/invites/' + encodeURIComponent(code) + '/join').then((raw) => one(raw, normalizeServer));
}

// ---- conversation tools ----
const convPathOf = (key: string): string => '/api/conversations/' + userPath(key);
/** S1: search the whole history of one conversation, newest first. */
export function searchConversation(convKey: string, q: string, before = 0): Promise<{ results: Message[]; hasMore: boolean }> {
  return socialJson<{ results?: unknown[]; hasMore?: boolean }>('GET', convPathOf(convKey) + '/search?q=' + encodeURIComponent(q) + (before ? '&before=' + before : '') + '&limit=25')
    .then((r) => ({ results: (Array.isArray(r?.results) ? r.results : []).map(normalizeMessage).filter((m) => m.id > 0), hasMore: r?.hasMore === true }));
}
/** S7: tell the others you're typing (fire and forget). */
export function sendTyping(convKey: string): void {
  void socialJson('POST', convPathOf(convKey) + '/typing').catch(() => undefined);
}
/** S10: every conversation and channel read up to now. */
export function markAllRead(): Promise<void> {
  return socialJson('POST', '/api/conversations/read-all').then(() => undefined);
}
/** S2: a channel's pinned messages, newest pin first. */
export function listPins(channelId: string): Promise<Message[]> {
  return socialJson<{ pins?: unknown[] }>('GET', convPathOf(channelId) + '/pins').then((r) => (Array.isArray(r?.pins) ? r.pins : []).map(normalizeMessage).filter((m) => m.id > 0));
}
export function setPinned(channelId: string, messageId: number, pin: boolean): Promise<void> {
  return (pin ? socialJson('POST', convPathOf(channelId) + '/pins', { messageId }) : socialJson('DELETE', convPathOf(channelId) + '/pins/' + messageId)).then(() => undefined);
}

/** E5: post a poll (groups and channels). */
export function sendPoll(convKey: string, question: string, options: string[], cid: string): Promise<Message> {
  return socialJson<unknown>('POST', convPathOf(convKey) + '/messages', { text: '', cid, poll: { question, options } }).then(normalizeMessage);
}
/** E5: vote for an option (0-based); -1 takes the vote back. */
export function votePoll(convKey: string, messageId: number, option: number): Promise<Poll | null> {
  return socialJson<{ poll?: unknown }>('POST', convPathOf(convKey) + '/messages/' + messageId + '/vote', { option }).then((r) => normalizePoll(r?.poll));
}

// ---- E6 server events ----
export function createEvent(serverId: string, title: string, description: string, start: number): Promise<ServerEvent | null> {
  return socialJson<unknown>('POST', serverPath(serverId) + '/events', { title, description, start }).then(normalizeEvent);
}
export function rsvpEvent(serverId: string, eventId: string, answer: 'going' | 'maybe' | 'none'): Promise<ServerEvent | null> {
  return socialJson<unknown>('POST', serverPath(serverId) + '/events/' + encodeURIComponent(eventId) + '/rsvp', { answer }).then(normalizeEvent);
}
export function deleteEvent(serverId: string, eventId: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/events/' + encodeURIComponent(eventId)).then(() => undefined);
}

// ---- E9 custom status ----
export interface MyStatus { statusText: string; statusExpires: number }
export function getMyStatus(): Promise<MyStatus> {
  return socialJson<Partial<MyStatus>>('GET', '/api/settings').then((r) => ({ statusText: typeof r?.statusText === 'string' ? r.statusText : '', statusExpires: typeof r?.statusExpires === 'number' ? r.statusExpires : 0 }));
}
/** "" clears it; `expiresIn` is seconds from now (0 keeps it until changed). */
export function setMyStatus(statusText: string, expiresIn: number): Promise<MyStatus> {
  return socialJson<Partial<MyStatus>>('PUT', '/api/settings', { statusText, statusExpiresIn: expiresIn })
    .then((r) => ({ statusText: typeof r?.statusText === 'string' ? r.statusText : '', statusExpires: typeof r?.statusExpires === 'number' ? r.statusExpires : 0 }));
}

/** Set a member's whole role list. */
export function setMemberRoles(serverId: string, username: string, roleIds: string[]): Promise<void> {
  return socialJson('PUT', serverPath(serverId) + '/members/' + userPath(username) + '/roles', { roleIds }).then(() => undefined);
}

// ---- a server's own emoji set ----
export function listServerEmojis(serverId: string): Promise<ServerEmoji[]> {
  return socialJson<ServerEmoji[]>('GET', serverPath(serverId) + '/emojis');
}
export async function addServerEmoji(serverId: string, shortcode: string, file: File): Promise<void> {
  await socialJson('POST', serverPath(serverId) + '/emojis', { shortcode, mime: file.type, data: await base64Of(file) });
}
export function removeServerEmoji(serverId: string, shortcode: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/emojis/' + encodeURIComponent(shortcode)).then(() => undefined);
}

export function addServerMember(serverId: string, username: string): Promise<Server> {
  return socialJson<unknown>('POST', serverPath(serverId) + '/members', { username }).then((raw) => one(raw, normalizeServer));
}

/** Owner removes someone, or a member leaves with their own name. */
export function removeServerMember(serverId: string, username: string): Promise<void> {
  return socialJson('DELETE', serverPath(serverId) + '/members/' + userPath(username)).then(() => undefined);
}

export function leaveServer(serverId: string, username: string): Promise<void> {
  return removeServerMember(serverId, username);
}

/** Base64 for the JSON upload frames, chunked to keep the argument list small. */
async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Upload one attachment as base64-in-JSON; returns the stored media name for the send frame. */
export async function uploadChatMedia(convKey: string, file: File): Promise<string> {
  const reply = await socialJson<{ name: string; url: string }>('POST', '/api/conversations/' + userPath(convKey) + '/media', {
    name: file.name, mime: file.type, data: await base64Of(file),
  });
  return reply.name;
}

/** The global shared custom emoji catalog. */
export interface ServerEmoji { shortcode: string; url: string }

export function listEmojis(): Promise<ServerEmoji[]> {
  return socialJson<ServerEmoji[]>('GET', '/api/emojis');
}

/** The caller's personal arsenal: the emoji their picker offers (own uploads + everything unlocked by joining servers). */
export function myArsenal(): Promise<ServerEmoji[]> {
  return socialJson<ServerEmoji[]>('GET', '/api/emojis/mine');
}

/** Add a custom emoji to the shared set (PNG/GIF/WebP, 256 KB max). */
export async function uploadEmoji(shortcode: string, file: File): Promise<void> {
  await socialJson('POST', '/api/emojis', { shortcode, mime: file.type, data: await base64Of(file) });
}

/** Remove an emoji you uploaded (or any emoji, if you are an admin). */
export function deleteEmoji(shortcode: string): Promise<void> {
  return socialJson('DELETE', '/api/emojis/' + encodeURIComponent(shortcode)).then(() => undefined);
}

// ---- voice (authenticated Cloudflare realtime proxy) ----
export interface VoiceSession { sessionId: string }
export interface VoiceIce { iceServers: RTCIceServer[] }
export interface VoiceSdp { type: string; sdp: string }
export interface VoiceTrackInfo { location?: string; mid?: string; trackName?: string; sessionId?: string }
export interface VoiceTracksReply { sessionDescription: VoiceSdp; tracks?: VoiceTrackInfo[]; requiresImmediateRenegotiation?: boolean }

const voicePath = (sid: string): string => '/api/voice/session/' + encodeURIComponent(sid);

export function voiceIce(): Promise<VoiceIce> {
  return socialJson<VoiceIce>('GET', '/api/voice/ice');
}

export function voiceSession(): Promise<VoiceSession> {
  return socialJson<VoiceSession>('POST', '/api/voice/session');
}

export function voiceNewTracks(sid: string, body: unknown): Promise<VoiceTracksReply> {
  return socialJson<VoiceTracksReply>('POST', voicePath(sid) + '/tracks', body);
}

export function voiceRenegotiate(sid: string, body: unknown): Promise<void> {
  return socialJson('PUT', voicePath(sid) + '/renegotiate', body).then(() => undefined);
}

export function voiceCloseTracks(sid: string, body: unknown): Promise<void> {
  return socialJson('PUT', voicePath(sid) + '/tracks/close', body).then(() => undefined);
}
