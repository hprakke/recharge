/**
 * B4: editor-only note pins. A note is a short text pinned to a cell, for the map maker ("tighten this jump", "secret
 * goes here"). Notes are part of the editor's copy of a map and never of the game's file: the map is saved as one file
 * (map.json, via amp.save) that the game reads and the hub uploads, so notes are kept beside it in local storage, by map
 * folder, and toMapJson never sees them. A new map's notes move to its folder when it is first saved.
 * Pure: the storage is passed in.
 */
import type { DraftStore } from './autosave.js';
import type { Cell } from './types.js';

export const NOTES_PREFIX = 'amp.notes.';
export const NOTE_MAX_CHARS = 280;
export const NOTES_MAX = 200;
export const NOTE_COLORS = ['#ffd24a', '#41f88d', '#4fc3ff', '#ff6fd8', '#ff8a80'] as const;

export interface Note { id: string; x: number; y: number; text: string; color: string }

export const notesKey = (mapId: string | null | undefined): string => NOTES_PREFIX + (mapId ? mapId : 'new');

/** Only well-formed notes, text trimmed and capped, at most NOTES_MAX, ids unique. */
export function cleanNotes(raw: unknown): Note[] {
  if (!Array.isArray(raw)) return [];
  const out: Note[] = [];
  const ids = new Set<string>();
  for (const n of raw as Array<Partial<Note> | null>) {
    if (!n || typeof n !== 'object' || !Number.isInteger(n.x) || !Number.isInteger(n.y) || typeof n.text !== 'string') continue;
    const text = n.text.trim().slice(0, NOTE_MAX_CHARS);
    if (!text) continue;
    let id = typeof n.id === 'string' && n.id ? n.id : 'n' + out.length;
    while (ids.has(id)) id += '_';
    ids.add(id);
    out.push({ id, x: n.x as number, y: n.y as number, text, color: typeof n.color === 'string' && /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : NOTE_COLORS[0] });
    if (out.length >= NOTES_MAX) break;
  }
  return out;
}

export function readNotes(store: DraftStore, mapId: string | null | undefined): Note[] {
  try { return cleanNotes(JSON.parse(store.getItem(notesKey(mapId)) || '[]')); } catch { return []; }
}

/** Write a map's notes (an empty list removes the key). False if the storage refused. */
export function writeNotes(store: DraftStore, mapId: string | null | undefined, notes: Note[]): boolean {
  try {
    if (!notes.length) store.removeItem(notesKey(mapId));
    else store.setItem(notesKey(mapId), JSON.stringify(cleanNotes(notes)));
    return true;
  } catch { return false; }
}

/** Move notes kept under one key to another (a new map saved into its folder). Notes already at the target are kept first. */
export function moveNotes(store: DraftStore, from: string | null | undefined, to: string): void {
  if (notesKey(from) === notesKey(to)) return;
  const moving = readNotes(store, from);
  if (!moving.length) return;
  writeNotes(store, to, [...readNotes(store, to), ...moving]);
  writeNotes(store, from, []);
}

/** A fresh note id that is not in the list. */
export function newNoteId(notes: Note[], now = Date.now()): string {
  let id = 'n' + now.toString(36);
  while (notes.some((n) => n.id === id)) id += 'x';
  return id;
}

/** The list with a note added at a cell (the text trimmed; an empty text adds nothing). */
export function addNote(notes: Note[], at: Cell, text: string, color: string = NOTE_COLORS[0], now = Date.now()): Note[] {
  const t = text.trim().slice(0, NOTE_MAX_CHARS);
  if (!t || notes.length >= NOTES_MAX) return notes;
  return [...notes, { id: newNoteId(notes, now), x: at.x, y: at.y, text: t, color }];
}

/** The list with one note's text (and colour) changed; an empty text removes it. */
export function editNote(notes: Note[], id: string, text: string, color?: string): Note[] {
  const t = text.trim().slice(0, NOTE_MAX_CHARS);
  if (!t) return removeNote(notes, id);
  return notes.map((n) => (n.id === id ? { ...n, text: t, color: color ?? n.color } : n));
}

export function removeNote(notes: Note[], id: string): Note[] { return notes.filter((n) => n.id !== id); }

/** The note pinned at a cell (the newest when several share it), or null. */
export function noteAt(notes: Note[], at: Cell): Note | null {
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].x === at.x && notes[i].y === at.y) return notes[i];
  return null;
}
