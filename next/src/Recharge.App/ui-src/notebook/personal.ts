// The notebook's personal layer (J5-J7): your own tags and pins on vault notes (kept on this computer, per vault), the
// tag filter, and the one-file Markdown export. Pure: the stores are passed in.
import { parseFrontmatter, type NoteInfo } from './markdown.js';

export const NOTE_TAGS_KEY = 'recharge:notebook:tags';
export const NOTE_PINS_KEY = 'recharge:notebook:pins';
export const TAG_MAX = 24;
export const TAGS_PER_NOTE_MAX = 12;
export const PINS_MAX = 50;

interface KeyStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** vault id -> note path -> tags (for NOTE_TAGS_KEY); vault id -> paths (for NOTE_PINS_KEY). */
export type TagMap = Record<string, Record<string, string[]>>;
export type PinMap = Record<string, string[]>;

/** A tag as typed: a leading # dropped, lower case, spaces to dashes, letters/digits/-/_// only, at most TAG_MAX. */
export function cleanTag(raw: string): string {
  return String(raw || '').trim().replace(/^#+/, '').toLowerCase().replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_\-/]/gu, '').slice(0, TAG_MAX).replace(/^[-/]+|[-/]+$/g, '');
}

function readJson(store: KeyStore | null, key: string): unknown {
  try { return JSON.parse((store && store.getItem(key)) || 'null'); } catch { return null; }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function cleanList(raw: unknown, clean: (s: string) => string, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const v = clean(value);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, max);
}

export function readNoteTags(store: KeyStore | null): TagMap {
  const raw = readJson(store, NOTE_TAGS_KEY);
  const out: TagMap = {};
  if (!isObject(raw)) return out;
  for (const [vault, notes] of Object.entries(raw)) {
    if (!isObject(notes)) continue;
    for (const [path, tags] of Object.entries(notes)) {
      const list = cleanList(tags, cleanTag, TAGS_PER_NOTE_MAX);
      if (list.length) (out[vault] ||= {})[path] = list;
    }
  }
  return out;
}

export function writeNoteTags(store: KeyStore | null, tags: TagMap): void {
  try { store?.setItem(NOTE_TAGS_KEY, JSON.stringify(tags)); } catch { /* not saved */ }
}

/** Adds a tag to a note (a no-op for an empty or duplicate tag, or past the per-note limit). Returns a new map. */
export function addNoteTag(tags: TagMap, vault: string, path: string, raw: string): TagMap {
  const tag = cleanTag(raw);
  const have = tags[vault]?.[path] || [];
  if (!tag || have.includes(tag) || have.length >= TAGS_PER_NOTE_MAX) return tags;
  return { ...tags, [vault]: { ...(tags[vault] || {}), [path]: [...have, tag] } };
}

export function removeNoteTag(tags: TagMap, vault: string, path: string, tag: string): TagMap {
  const have = tags[vault]?.[path];
  if (!have || !have.includes(tag)) return tags;
  const notes = { ...(tags[vault] || {}) };
  const left = have.filter((t) => t !== tag);
  if (left.length) notes[path] = left; else delete notes[path];
  const out = { ...tags, [vault]: notes };
  if (Object.keys(notes).length === 0) delete out[vault];
  return out;
}

/** A note's tags: the vault's own (from its frontmatter) and yours, cleaned, no duplicates, vault ones first. */
export function noteTags(note: Pick<NoteInfo, 'path' | 'tags'>, mine: Record<string, string[]> | undefined): string[] {
  const out: string[] = [];
  for (const raw of [...(note.tags || []), ...(mine?.[note.path] || [])]) {
    const tag = cleanTag(raw);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Every tag in the vault with how many notes carry it, most used first, then A-Z. */
export function allNoteTags(notes: Array<Pick<NoteInfo, 'path' | 'tags'>>, mine: Record<string, string[]> | undefined): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const note of notes) for (const tag of noteTags(note, mine)) counts.set(tag, (counts.get(tag) || 0) + 1);
  return Array.from(counts, ([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** The notes carrying a tag (or a tag under it: "guide" matches "guide/maps"), A-Z by title. */
export function notesWithTag<T extends Pick<NoteInfo, 'path' | 'tags' | 'title'>>(notes: T[], mine: Record<string, string[]> | undefined, rawTag: string): T[] {
  const tag = cleanTag(rawTag);
  if (!tag) return [];
  return notes
    .filter((note) => noteTags(note, mine).some((t) => t === tag || t.startsWith(tag + '/')))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// ---- pins (J6) ----

export function readPins(store: KeyStore | null): PinMap {
  const raw = readJson(store, NOTE_PINS_KEY);
  const out: PinMap = {};
  if (!isObject(raw)) return out;
  for (const [vault, paths] of Object.entries(raw)) {
    const list = cleanList(paths, (s) => s.trim(), PINS_MAX);
    if (list.length) out[vault] = list;
  }
  return out;
}

export function writePins(store: KeyStore | null, pins: PinMap): void {
  try { store?.setItem(NOTE_PINS_KEY, JSON.stringify(pins)); } catch { /* not saved */ }
}

/** Pins or unpins a note; a new pin goes to the top. Past PINS_MAX the oldest pin drops off. */
export function togglePin(pins: PinMap, vault: string, path: string): PinMap {
  const have = pins[vault] || [];
  const next = have.includes(path) ? have.filter((p) => p !== path) : [path, ...have].slice(0, PINS_MAX);
  const out = { ...pins, [vault]: next };
  if (next.length === 0) delete out[vault];
  return out;
}

/** The pinned notes that still exist in the vault, in pin order. */
export function pinnedNotes<T extends Pick<NoteInfo, 'path'>>(byPath: ReadonlyMap<string, T>, paths: string[] | undefined): T[] {
  return (paths || []).map((path) => byPath.get(path)).filter((note): note is T => !!note);
}

// ---- export (J7) ----

/** A file name for the export: the vault title made safe, and the day. */
export function exportFileName(title: string, day: string): string {
  const base = String(title || 'notebook').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'notebook';
  return base + '-notes-' + day + '.md';
}

/**
 * Every note as one Markdown file: a title line, a contents list, then each note (frontmatter dropped, headings pushed
 * one level down so each note's title is the only "##") with its folder and tags. Notes are in path order.
 */
export function buildExport(
  vaultTitle: string,
  notes: Array<{ path: string; title: string; text: string; tags?: string[] }>,
  day: string,
): string {
  const sorted = notes.slice().sort((a, b) => a.path.localeCompare(b.path));
  const out: string[] = ['# ' + (vaultTitle || 'Notebook'), '', 'Exported from Recharge on ' + day + ' · ' + sorted.length + (sorted.length === 1 ? ' note' : ' notes'), ''];
  if (sorted.length) {
    out.push('## Contents', '');
    for (const note of sorted) out.push('- ' + note.title + ' (' + note.path + ')');
    out.push('');
  }
  for (const note of sorted) {
    const body = parseFrontmatter(note.text.replace(/\r\n?/g, '\n')).body;
    let fence = '';
    const lines = body.split('\n').map((line) => {
      const f = /^\s*(`{3,}|~{3,})/.exec(line);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = ''; return line; }
      return !fence && /^#{1,5}\s/.test(line) ? '#' + line : line;
    });
    out.push('---', '', '## ' + note.title, '');
    const folder = note.path.includes('/') ? note.path.slice(0, note.path.lastIndexOf('/')) : '';
    const meta = [folder ? 'Folder: ' + folder : '', note.tags && note.tags.length ? 'Tags: ' + note.tags.map((t) => '#' + t).join(' ') : ''].filter(Boolean);
    if (meta.length) out.push('*' + meta.join(' · ') + '*', '');
    out.push(lines.join('\n').trim(), '');
  }
  return out.join('\n');
}
