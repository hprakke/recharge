/**
 * #29/#30: live co-editing for the Amplifier. Every edit to the map is one value in one layer, so a session only has
 * to send (layer, key, value) to the others and apply theirs. Last write wins per cell, in the order the server relays.
 * Remote edits go straight into the map (not into this editor's undo history: undo only reverts your own changes).
 * DOM-free and transport-free, so it is testable; social.ts connects it to the social server.
 */
import type { AmpMap } from '../core/map.js';
import { mergeAuthors } from '../model.js';

/** One change: a layer, a cell key, and the new value (d: true when it was removed). */
export interface Op { l: string; k: string; v?: unknown; d?: 1 }

/** A marker op the host sends after uploading a fresh snapshot, so a joiner knows when to fetch it. */
export const SNAP_LAYER = '@snap';

export interface Transport {
  send(type: 'amp.ops' | 'amp.cursor' | 'amp.chat', payload: Record<string, unknown>): void;
}

/** A17: what a peer's editor shows: the level point at its middle and its zoom. */
export interface PeerView { x: number; y: number; zoom: number }
export interface Peer { name: string; x: number; y: number; at: number; color: string; view?: PeerView }

/** A16: one line of the room's chat. */
export interface ChatLine { from: string; text: string; at: number; mine: boolean }
export const CHAT_MAX_CHARS = 300;
export const CHAT_KEEP = 100;

/** A18: the in-app link that opens the editor and joins a room. */
export const joinLink = (code: string): string => '#/amp/new?join=' + encodeURIComponent(code);
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/;
/** A room code from what someone pasted: the code itself (any case, spaces and dashes ignored) or a join link. Null if neither. */
export function parseRoomCode(text: string): string | null {
  const t = text.trim();
  const m = /[?&]join=([A-Za-z0-9]+)/.exec(t);
  const code = (m ? m[1] : t).replace(/[\s-]/g, '').toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

/** Clean a chat line for sending: trimmed, one line, at most CHAT_MAX_CHARS. Empty when nothing is left. */
export function cleanChat(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, CHAT_MAX_CHARS);
}

export interface RosterFrame { members: string[]; authors: string[]; owner: string; mapName?: string }

/** One frame from the server for this room. */
export type Frame =
  | { type: 'amp.ops'; from: string; ops: unknown }
  | { type: 'amp.cursor'; from: string; x: number; y: number; vx?: number; vy?: number; vz?: number }
  | { type: 'amp.chat'; from: string; text: unknown }
  | ({ type: 'amp.roster' } & RosterFrame)
  | { type: 'amp.closed' };

const PEER_COLORS = ['#ff7ac8', '#4dc8ff', '#ffe14d', '#9a5cff', '#ff9a3c', '#3ce6e6', '#b6ff3c', '#ff4d4d'];

export function peerColor(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return PEER_COLORS[h % PEER_COLORS.length];
}

/** Split ops into batches whose JSON stays under maxChars (the server refuses socket frames over 16 KB). */
export function batchOps(ops: Op[], maxChars: number): Op[][] {
  const batches: Op[][] = [];
  let current: Op[] = [];
  let size = 2;
  for (const op of ops) {
    const n = JSON.stringify(op).length + 1;
    if (n > maxChars) continue; // a single value this large can't travel; the next snapshot carries it
    if (current.length && size + n > maxChars) { batches.push(current); current = []; size = 2; }
    current.push(op);
    size += n;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** Validate one incoming op (it came from another client: trust nothing). */
export function readOp(raw: unknown): Op | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.l !== 'string' || typeof o.k !== 'string' || o.l.length > 64 || o.k.length > 64) return null;
  if (o.d === 1) return { l: o.l, k: o.k, d: 1 };
  if (!('v' in o) || o.v === undefined) return null;
  return { l: o.l, k: o.k, v: o.v };
}

export interface SessionOptions {
  /** Layers this editor knows; edits to any other layer are ignored. */
  knownLayer?: (layer: string) => boolean;
  maxChars?: number;
  cursorMs?: number;
  now?: () => number;
  /** A snapshot marker arrived (rev). */
  onSnapshot?: (rev: number) => void;
  /** A16: a chat line arrived from someone else. */
  onChat?: () => void;
  /** Something about the session changed (roster, peers, remote edits). */
  onChange?: () => void;
  onClosed?: () => void;
}

export class CollabSession {
  readonly room: string;
  readonly me: string;
  map: AmpMap;
  members: string[] = [];
  authors: string[] = [];
  owner = '';
  readonly peers = new Map<string, Peer>();
  /** A16: the room's chat, oldest first (at most CHAT_KEEP lines). */
  chat: ChatLine[] = [];
  /** Edits made here and not sent yet, newest per cell. */
  private pending = new Map<string, Op>();
  private applying = false;
  private unsubscribe: () => void = () => {};
  private lastCursor = 0;
  /** Ops that arrive while the joiner is still loading the snapshot. */
  private held: Op[] | null = null;
  private readonly o: Required<Omit<SessionOptions, 'onSnapshot' | 'onChange' | 'onClosed' | 'onChat'>> & SessionOptions;

  private transport: Transport;

  constructor(room: string, me: string, map: AmpMap, transport: Transport, options: SessionOptions = {}) {
    this.transport = transport;
    this.room = room;
    this.me = me;
    this.map = map;
    this.o = { knownLayer: () => true, maxChars: 12000, cursorMs: 250, now: () => Date.now(), ...options };
    this.attach(map);
  }

  /** Follow a (new) map: local edits to it are sent. */
  attach(map: AmpMap): void {
    this.unsubscribe();
    this.map = map;
    this.unsubscribe = map.onChange((layer, key, _before, after) => {
      if (this.applying) return;
      this.pending.set(layer + '\u0001' + key, after === undefined ? { l: layer, k: key, d: 1 } : { l: layer, k: key, v: after });
    });
  }

  /** A joiner holds incoming ops until its snapshot is loaded, then calls release(). */
  hold(): void { this.held = []; }
  release(): void {
    const held = this.held ?? [];
    this.held = null;
    this.apply(held);
  }

  get hasPending(): boolean { return this.pending.size > 0; }

  /** Send what changed since the last flush: at most maxBatches frames (the server allows ~10 socket frames a second);
   *  the rest stays queued for the next flush. */
  flush(maxBatches = 2): number {
    if (!this.pending.size) return 0;
    const ops = [...this.pending.values()];
    this.pending.clear();
    const batches = batchOps(ops, this.o.maxChars);
    const now = batches.slice(0, maxBatches);
    for (const b of now) this.transport.send('amp.ops', { ops: b });
    for (const b of batches.slice(maxBatches)) for (const op of b) {
      const key = op.l + '' + op.k;
      if (!this.pending.has(key)) this.pending.set(key, op);
    }
    return now.length;
  }

  /** Tell the others a fresh snapshot is up. */
  announceSnapshot(rev: number): void {
    this.transport.send('amp.ops', { ops: [{ l: SNAP_LAYER, k: String(rev), v: 1 }] });
  }

  /** Where this editor's pointer is (level units); throttled. */
  cursor(x: number, y: number, view?: PeerView): boolean {
    const t = this.o.now();
    if (t - this.lastCursor < this.o.cursorMs) return false;
    this.lastCursor = t;
    const v = view && Number.isFinite(view.x) && Number.isFinite(view.y) && Number.isFinite(view.zoom) ? { vx: Math.round(view.x), vy: Math.round(view.y), vz: Math.round(view.zoom * 1000) / 1000 } : {};
    this.transport.send('amp.cursor', { x: Math.round(x), y: Math.round(y), ...v });
    return true;
  }

  /** A16: say something in the room. Returns the line added (null when the text was empty). */
  say(text: string): ChatLine | null {
    const clean = cleanChat(text);
    if (!clean) return null;
    const line: ChatLine = { from: this.me, text: clean, at: this.o.now(), mine: true };
    this.pushChat(line);
    this.transport.send('amp.chat', { text: clean });
    return line;
  }

  private pushChat(line: ChatLine): void {
    this.chat.push(line);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
  }

  receive(frame: Frame): void {
    switch (frame.type) {
      case 'amp.ops': {
        if (frame.from.toLowerCase() === this.me.toLowerCase()) return;
        const ops = Array.isArray(frame.ops) ? frame.ops.map(readOp).filter((o): o is Op => o !== null) : [];
        const snap = ops.find((o) => o.l === SNAP_LAYER);
        if (snap) this.o.onSnapshot?.(Number(snap.k) || 0);
        const edits = ops.filter((o) => o.l !== SNAP_LAYER);
        if (edits.length) this.authors = mergeAuthors(this.authors, [frame.from]);
        if (this.held) this.held.push(...edits);
        else this.apply(edits);
        break;
      }
      case 'amp.cursor': {
        if (frame.from.toLowerCase() === this.me.toLowerCase() || !Number.isFinite(frame.x) || !Number.isFinite(frame.y)) return;
        const view = Number.isFinite(frame.vx) && Number.isFinite(frame.vy) && Number.isFinite(frame.vz) && (frame.vz as number) > 0
          ? { x: frame.vx as number, y: frame.vy as number, zoom: frame.vz as number } : this.peers.get(frame.from)?.view;
        this.peers.set(frame.from, { name: frame.from, x: frame.x, y: frame.y, at: this.o.now(), color: peerColor(frame.from), ...(view ? { view } : {}) });
        this.o.onChange?.();
        break;
      }
      case 'amp.chat': {
        if (typeof frame.from !== 'string' || frame.from.toLowerCase() === this.me.toLowerCase() || typeof frame.text !== 'string') return;
        const text = cleanChat(frame.text);
        if (!text) return;
        this.pushChat({ from: frame.from, text, at: this.o.now(), mine: false });
        this.o.onChat?.();
        this.o.onChange?.();
        break;
      }
      case 'amp.roster': {
        this.members = frame.members.filter((m) => typeof m === 'string');
        this.authors = mergeAuthors(this.authors, frame.authors);
        this.owner = frame.owner;
        for (const name of [...this.peers.keys()]) if (!this.members.some((m) => m.toLowerCase() === name.toLowerCase())) this.peers.delete(name);
        this.map.authors = mergeAuthors(this.map.authors, this.authors);
        this.o.onChange?.();
        break;
      }
      case 'amp.closed':
        this.o.onClosed?.();
        break;
    }
  }

  /** Peers whose cursor moved recently. */
  livePeers(maxAgeMs = 10000): Peer[] {
    const t = this.o.now();
    return [...this.peers.values()].filter((p) => t - p.at <= maxAgeMs);
  }

  private apply(ops: Op[]): void {
    if (!ops.length) return;
    this.applying = true;
    try {
      for (const op of ops) {
        if (!this.o.knownLayer(op.l)) continue;
        const key = op.l + '\u0001' + op.k;
        // our own unsent edit of the same cell is newer than this one: keep ours (it goes out on the next flush)
        if (this.pending.has(key)) continue;
        this.map.set(op.l, op.k, op.d ? undefined : op.v);
      }
    } finally {
      this.applying = false;
    }
    this.map.authors = mergeAuthors(this.map.authors, this.authors);
    this.o.onChange?.();
  }

  dispose(): void {
    this.unsubscribe();
    this.pending.clear();
    this.peers.clear();
  }
}
