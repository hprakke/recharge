/**
 * Small look helpers for the profile editor. DOM-free (storage is passed in), so they are unit-tested.
 *  - name gradient directions: quick picks over the existing name.angle (no new profile field)
 *  - a random look: a random modular frame, frame colours and name gradient over a random preset-like style
 *  - saved looks: your own looks kept on this computer (localStorage), as style codes with a name
 *  - banner colour swatches
 */
import { exportStyle, importStyle } from './codec.js';
import { allModularIds, modularColorCount } from './frameParts.js';
import { applyPreset, randomStyle } from './presets.js';
import { cleanText, sanitize, type Ext } from './schema.js';

/* ---------------- name gradient direction ---------------- */

/** Direction presets for a name gradient. They set name.angle; the angle slider stays for anything in between. */
export const GRADIENT_DIRECTIONS = [
  { value: 'horizontal', label: 'Horizontal', angle: 90 },
  { value: 'diagonal', label: 'Diagonal', angle: 135 },
  { value: 'vertical', label: 'Vertical', angle: 180 },
] as const;
export type GradientDirection = (typeof GRADIENT_DIRECTIONS)[number]['value'];

/** The direction an angle draws (either way round counts), or '' for an angle in between. */
export function directionOf(angle: number): GradientDirection | '' {
  const a = ((Math.round(angle) % 180) + 180) % 180;
  if (a === 90) return 'horizontal';
  if (a === 0) return 'vertical';
  if (a === 45 || a === 135) return 'diagonal';
  return '';
}

export function angleOf(direction: string): number | null {
  return GRADIENT_DIRECTIONS.find((d) => d.value === direction)?.angle ?? null;
}

/* ---------------- random look ---------------- */

function randomHex(rng: () => number): string {
  // Bright enough to read on the dark app: each channel 64..255.
  let out = '#';
  for (let i = 0; i < 3; i++) out += (64 + Math.floor(rng() * 192)).toString(16).padStart(2, '0');
  return out;
}

/**
 * A random look over `ext`: the preset generator's palette and choices, then a random modular frame with its own colours
 * and a random name gradient (2-3 stops, one of the directions). Your words, picture crop and privacy stay.
 */
export function randomLook(ext: Ext, rng: () => number = Math.random): Ext {
  const base = applyPreset(ext, randomStyle(rng));
  const ids = allModularIds();
  const frame = ids[Math.floor(rng() * ids.length) % ids.length];
  const frameColors: string[] = [];
  for (let i = 0; i < modularColorCount(frame); i++) frameColors.push(i === 0 ? base.theme.accent ?? randomHex(rng) : randomHex(rng));
  const stops = [base.name.colors[0] ?? randomHex(rng), randomHex(rng)];
  if (rng() < 0.35) stops.push(randomHex(rng));
  const dir = GRADIENT_DIRECTIONS[Math.floor(rng() * GRADIENT_DIRECTIONS.length) % GRADIENT_DIRECTIONS.length];
  return sanitize({
    ...base,
    name: { ...base.name, mode: 'gradient', colors: stops, angle: dir.angle },
    avatar: { ...base.avatar, frame, frameColors },
  });
}

/* ---------------- saved looks ---------------- */

export interface SavedLook { name: string; code: string; at: number }
export interface LookStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const LOOKS_KEY = 'recharge.profile.looks.v1';
export const MAX_LOOKS = 20;
export const LOOK_NAME_MAX = 30;
const CODE_MAX = 6000;

/** A look name as stored: one line, no control characters, trimmed, at most LOOK_NAME_MAX characters. */
export function lookName(raw: unknown): string {
  return cleanText(raw, LOOK_NAME_MAX);
}

/** The saved looks in a stored value; anything malformed is skipped (never throws). */
export function parseLooks(raw: string | null): SavedLook[] {
  let data: unknown;
  try { data = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const out: SavedLook[] = [];
  for (const entry of data) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const name = lookName(e.name);
    if (!name || typeof e.code !== 'string' || !e.code.startsWith('RP1.') || e.code.length > CODE_MAX) continue;
    if (out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, code: e.code, at: typeof e.at === 'number' && Number.isFinite(e.at) ? e.at : 0 });
    if (out.length >= MAX_LOOKS) break;
  }
  return out;
}

/** Saves the look of `ext` under `name` (newest first); the same name, in any case, is replaced. Null when the name is empty. */
export function addLook(list: SavedLook[], name: string, ext: Ext, now: number = Date.now()): SavedLook[] | null {
  const clean = lookName(name);
  if (!clean) return null;
  const rest = list.filter((x) => x.name.toLowerCase() !== clean.toLowerCase());
  return [{ name: clean, code: exportStyle(ext), at: now }, ...rest].slice(0, MAX_LOOKS);
}

export function removeLook(list: SavedLook[], name: string): SavedLook[] {
  return list.filter((x) => x.name !== name);
}

/** The draft with a saved look laid over it (style only, like a style code). Throws if the saved code is damaged. */
export function applyLook(look: SavedLook, current: Ext): Ext {
  return importStyle(look.code, current);
}

export function loadLooks(storage: LookStorage | null): SavedLook[] {
  try { return storage ? parseLooks(storage.getItem(LOOKS_KEY)) : []; } catch { return []; }
}

/** Stores the list; false when storage is unavailable or full. */
export function storeLooks(storage: LookStorage | null, list: SavedLook[]): boolean {
  try {
    if (!storage) return false;
    storage.setItem(LOOKS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/* ---------------- banner colour swatches ---------------- */

/** Dark, readable banner colours, shown as ready-made previews next to the banner colour picker. */
export const BANNER_SWATCHES = [
  '#1f3a2a', '#0f2a1c', '#06182e', '#0d1038', '#150a2b', '#2a0f2e', '#2a1008', '#1d1606', '#161616', '#10161d', '#33122a', '#0a1a08',
] as const;

function shadeHex(colour: string, factor: number): string {
  const n = parseInt(colour.slice(1), 16);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * factor).toString(16).padStart(2, '0')).join('');
}

/** Swatches for the banner colour: deep shades of your own colours first (accent, frame, name), then the fixed set. No repeats. */
export function bannerSwatches(ext: Ext, max = 12): string[] {
  const own = [ext.theme.accent, ext.avatar.frameColors[0], ext.name.mode !== 'default' ? ext.name.colors[0] : null]
    .filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c))
    .map((c) => shadeHex(c, 0.28));
  const out: string[] = [];
  for (const c of [...own, ...BANNER_SWATCHES]) if (!out.includes(c) && out.length < max) out.push(c);
  return out;
}
