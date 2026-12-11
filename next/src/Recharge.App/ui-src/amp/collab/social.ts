/**
 * #29/#30: a co-editing room over the Recharge social server. The host opens a room (POST /api/amp/rooms) and shares
 * its code; edits and cursors travel over the social socket (amp.* frames); the whole map goes up as a snapshot
 * (PUT .../snapshot) whenever someone new joins and every so often, and a joiner starts from it (GET .../snapshot).
 */
import { call } from '../../bridge.js';
import { socialJson } from '../../social/api.js';
import { openFeed, type FeedEvent } from '../../social/events.js';
import type { AmpMap } from '../core/map.js';
import { contentLayerOf } from '../core/layers.js';
import { CONTENT } from '../content/index.js';
import { fromMapJson, toMapJson } from '../model.js';
import { CollabSession, type ChatLine, type Frame, type PeerView } from './session.js';

export interface RoomHost {
  /** The map being edited (it changes when a joiner loads the snapshot). */
  map(): AmpMap;
  setMap(map: AmpMap): void;
  /** Something about the room changed: roster, cursors, remote edits. */
  changed(): void;
  closed(reason: string): void;
  /** A16: a chat line arrived from someone else. */
  chat?(): void;
}

const FLUSH_MS = 300;
const SNAPSHOT_EVERY_MS = 20000;
const SNAPSHOT_WAIT_MS = 2500;

const KNOWN = new Set(CONTENT.map((c) => c.layer));
const knownLayer = (layer: string): boolean => KNOWN.has(contentLayerOf(layer));

export class LiveRoom {
  readonly session: CollabSession;
  readonly isHost: boolean;
  private stopFeed: () => void = () => {};
  private timer = 0;
  private snapTimer = 0;
  private edits = 0;
  private uploadedAt = 0;
  private knownMembers = 0;
  private loading = false;
  private disposed = false;
  private stopCount: () => void = () => {};

  readonly code: string;
  private host: RoomHost;

  private constructor(code: string, me: string, isHost: boolean, host: RoomHost) {
    this.code = code;
    this.host = host;
    this.isHost = isHost;
    this.session = new CollabSession(code, me, host.map(), { send: (type, payload) => this.send(type, payload) }, {
      knownLayer,
      onChange: () => this.onRoster(),
      onSnapshot: () => { if (!this.isHost && this.loading) void this.loadSnapshot(); },
      onClosed: () => this.end('The host closed the editing room.'),
      onChat: () => this.host.chat?.(),
    });
  }

  /** Open a new room for the map in the editor. */
  static async host(me: string, mapName: string, host: RoomHost): Promise<LiveRoom> {
    const reply = await socialJson<{ room: string }>('POST', '/api/amp/rooms', { mapName });
    const room = new LiveRoom(reply.room, me, true, host);
    room.start();
    await room.uploadSnapshot();
    return room;
  }

  /** Join someone's room by its code; the editor's map is replaced by the room's. */
  static async join(me: string, code: string, host: RoomHost): Promise<LiveRoom> {
    const room = new LiveRoom(code.trim().toUpperCase(), me, false, host);
    room.loading = true;
    room.session.hold();
    room.start();
    // the host uploads a fresh snapshot when it sees us in the roster; if that marker is slow, take whatever is up
    window.setTimeout(() => { if (room.loading) void room.loadSnapshot(); }, SNAPSHOT_WAIT_MS);
    return room;
  }

  private start(): void {
    this.stopFeed = openFeed((event) => this.onEvent(event));
    this.sendJoin();
    this.countEdits();
    this.timer = window.setInterval(() => this.session.flush(), FLUSH_MS);
    if (this.isHost) this.snapTimer = window.setInterval(() => { if (this.edits > 0 && Date.now() - this.uploadedAt > SNAPSHOT_EVERY_MS) void this.uploadSnapshot(); }, 5000);
  }

  private countEdits(): void {
    this.stopCount();
    this.stopCount = this.session.map.onChange(() => { this.edits++; });
  }

  private sendJoin(): void {
    void call('social.send', { frame: { type: 'amp.join', room: this.code, ref: 'amp-join-' + this.code } }).catch(() => undefined);
  }

  private send(type: string, payload: Record<string, unknown>): void {
    if (this.disposed) return;
    void call('social.send', { frame: { type, room: this.code, ...payload } }).catch(() => undefined);
  }

  private onEvent(event: FeedEvent): void {
    // the socket came back (or the feed started): rejoin, the server forgot this connection
    if (event.type === 'connected') { this.sendJoin(); return; }
    if (event.type === 'error' && String(event.ref ?? '').startsWith('amp-')) { this.end(String(event.error ?? 'The editing room refused you.')); return; }
    if (event.room !== this.code || typeof event.type !== 'string' || !event.type.startsWith('amp.')) return;
    if (event.type === 'amp.joined') return;
    this.session.receive(event as unknown as Frame);
  }

  private onRoster(): void {
    // someone new arrived: give them the map as it is now
    if (this.isHost && this.session.members.length > this.knownMembers) void this.uploadSnapshot();
    this.knownMembers = this.session.members.length;
    this.host.changed();
  }

  async uploadSnapshot(): Promise<void> {
    if (this.disposed) return;
    this.session.flush(Infinity);
    this.edits = 0;
    this.uploadedAt = Date.now();
    const map = this.host.map();
    map.authors = [...new Set([...map.authors, ...this.session.authors])];
    const reply = await socialJson<{ rev: number }>('PUT', '/api/amp/rooms/' + this.code + '/snapshot', { map: JSON.stringify(toMapJson(map)) });
    this.session.announceSnapshot(reply.rev);
  }

  private async loadSnapshot(): Promise<void> {
    if (!this.loading) return;
    this.loading = false;
    try {
      const reply = await socialJson<{ map: string; authors: string[] }>('GET', '/api/amp/rooms/' + this.code + '/snapshot');
      const map = fromMapJson(JSON.parse(reply.map));
      map.authors = [...new Set([...map.authors, ...(reply.authors || [])])];
      this.host.setMap(map);
      this.session.attach(map);
      this.countEdits();
      this.session.release();
      this.host.changed();
    } catch (error) {
      this.end('Could not load the room\'s map: ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  /** The editor's pointer and view; false when throttled (not sent). */
  pointer(x: number, y: number, view?: PeerView): boolean { return this.session.cursor(x, y, view); }

  /** A16: say something to the room. */
  say(text: string): ChatLine | null { return this.session.say(text); }

  private end(reason: string): void {
    if (this.disposed) return;
    this.dispose();
    this.host.closed(reason);
  }

  /** Leave (a host also closes the room for everyone). */
  async leave(): Promise<void> {
    if (this.disposed) return;
    this.session.flush(Infinity);
    this.send('amp.leave', {});
    if (this.isHost) await socialJson('DELETE', '/api/amp/rooms/' + this.code).catch(() => undefined);
    this.dispose();
  }

  private dispose(): void {
    this.disposed = true;
    window.clearInterval(this.timer);
    window.clearInterval(this.snapTimer);
    this.stopFeed();
    this.stopCount();
    this.session.dispose();
  }
}
