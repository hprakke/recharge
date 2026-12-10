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
  send(type: 'amp.ops' | 'amp.cursor', payload: Record<string, unknown>): void;
}

export interface Peer { name: string; x: number; y: number; at: number; color: string }

export interface RosterFrame { members: string[]; authors: string[]; owner: string; mapName?: string }

/** One frame from the server for this room. */
export type Frame =
  | { type: 'amp.ops'; from: string; ops: unknown }
  | { type: 'amp.cursor'; from: string; x: number; y: number }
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
  /** Edits made here and not sent yet, newest per cell. */
  private pending = new Map<string, Op>();
  private applying = false;
  private unsubscribe: () => void = () => {};
  private lastCursor = 0;
  /** Ops that arrive while the joiner is still loading the snapshot. */
  private held: Op[] | null = null;
  private readonly o: Required<Omit<SessionOptions, 'onSnapshot' | 'onChange' | 'onClosed'>> & SessionOptions;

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
  cursor(x: number, y: number): boolean {
    const t = this.o.now();
    if (t - this.lastCursor < this.o.cursorMs) return false;
    this.lastCursor = t;
    this.transport.send('amp.cursor', { x: Math.round(x), y: Math.round(y) });
    return true;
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
        this.peers.set(frame.from, { name: frame.from, x: frame.x, y: frame.y, at: this.o.now(), color: peerColor(frame.from) });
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
