/**
 * Turns a Recharge profile look (avatar frame, avatar shape, name effects) into plain data the game can draw (#7).
 * The game has no CSS, so the frame's CSS background is sampled here into RING_SAMPLES colours around the ring
 * (clockwise from the top, like CSS conic-gradient), and the game only interpolates between them.
 */
import { ringFor, validHex, type Ring } from '../community/format.js';
import type { ChipStyle } from '../profile/store.js';

export const RING_SAMPLES = 72;
/** Effects the game draws; the rest of NameStyle (font, weight, spacing) has no in-game equivalent. */
export const GAME_EFFECTS = ['shimmer', 'glow', 'outline', 'pixel', 'rainbow', 'pulse'];
export const GAME_SHAPES = ['circle', 'squircle', 'hex', 'diamond'];

type Rgba = [number, number, number, number];
interface Stop { color: Rgba; pos: number | null }

function hexRgba(text: string): Rgba | null {
  const t = text.trim().toLowerCase();
  if (t === 'transparent') return [0, 0, 0, 0];
  const hex = validHex(t);
  if (!hex) return null;
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
}

function toHex8(c: Rgba): string {
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Mix two colours like CSS does across transparent stops: a transparent end keeps the other end's colour. */
function mix(a: Rgba, b: Rgba, t: number): Rgba {
  const ca = a[3] === 0 ? b : a;
  const cb = b[3] === 0 ? a : b;
  return [
    ca[0] + (cb[0] - ca[0]) * t,
    ca[1] + (cb[1] - ca[1]) * t,
    ca[2] + (cb[2] - ca[2]) * t,
    a[3] + (b[3] - a[3]) * t,
  ];
}

function degrees(token: string): number | null {
  const m = /^(-?\d+(?:\.\d+)?)(deg)?$/.exec(token.trim());
  return m ? parseFloat(m[1]) : null;
}

/** The stops of a conic-gradient argument list, with CSS's rules for missing positions applied. */
function conicStops(args: string[], repeating: boolean): Stop[] | null {
  const stops: Stop[] = [];
  for (const arg of args) {
    const parts = arg.trim().split(/\s+/);
    const color = hexRgba(parts[0]);
    if (!color) return null;
    const positions = parts.slice(1).map(degrees);
    if (positions.some((p) => p === null)) return null;
    if (positions.length === 0) stops.push({ color, pos: null });
    for (const p of positions) stops.push({ color, pos: p });
  }
  if (stops.length === 0) return null;
  if (stops[0].pos === null) stops[0].pos = 0;
  if (!repeating && stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 360;
  // A stop never sits before the one ahead of it.
  let max = stops[0].pos ?? 0;
  for (const s of stops) if (s.pos !== null) { if (s.pos < max) s.pos = max; max = s.pos; }
  // Unpositioned stops are spread evenly between their positioned neighbours.
  for (let i = 0; i < stops.length; i++) {
    if (stops[i].pos !== null) continue;
    let j = i;
    while (j < stops.length && stops[j].pos === null) j++;
    const from = stops[i - 1].pos as number;
    const to = j < stops.length ? (stops[j].pos as number) : from;
    for (let k = i; k < j; k++) stops[k].pos = from + ((to - from) * (k - i + 1)) / (j - i + 1);
    i = j;
  }
  return stops;
}

function sampleStops(stops: Stop[], angle: number): Rgba {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (angle <= (first.pos as number)) return first.color;
  if (angle >= (last.pos as number)) return last.color;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i].pos as number;
    const b = stops[i + 1].pos as number;
    if (angle >= a && angle <= b) return b - a < 1e-6 ? stops[i + 1].color : mix(stops[i].color, stops[i + 1].color, (angle - a) / (b - a));
  }
  return last.color;
}

function splitArgs(inner: string): string[] {
  return inner.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

type Sampler = (deg: number) => Rgba;

/** A function giving the colour of a CSS ring background at an angle (0 = top, clockwise), or null if it can't be read. */
function ringSampler(background: string): Sampler | null {
  const bg = background.trim();
  const solid = hexRgba(bg);
  if (solid) return () => solid;
  const m = /^(repeating-)?(conic|linear)-gradient\((.*)\)$/.exec(bg);
  if (!m) return null;
  const repeating = !!m[1];
  const args = splitArgs(m[3]);
  if (m[2] === 'linear') {
    const angle = degrees(args[0]);
    const colors = (angle === null ? args : args.slice(1)).map(hexRgba);
    if (colors.length < 2 || colors.some((c) => !c)) return null;
    const dir = ((angle ?? 180) * Math.PI) / 180;
    const stops: Stop[] = colors.map((c, i) => ({ color: c as Rgba, pos: i / (colors.length - 1) }));
    // Where a point of the ring lands along the gradient line (0..1), in screen coordinates as CSS draws it.
    return (deg) => {
      const r = (deg * Math.PI) / 180;
      const t = 0.5 + 0.5 * (Math.sin(r) * Math.sin(dir) + Math.cos(r) * Math.cos(dir));
      return sampleStops(stops, Math.max(0, Math.min(1, t)));
    };
  }
  const stops = conicStops(args, repeating);
  if (!stops) return null;
  if (!repeating) return (deg) => sampleStops(stops, deg);
  const start = stops[0].pos as number;
  const period = (stops[stops.length - 1].pos as number) - start;
  if (period <= 0) return null;
  return (deg) => sampleStops(stops, start + ((((deg - start) % period) + period) % period));
}

/** The ring's colour at RING_SAMPLES evenly spaced angles, clockwise from the top, as #RRGGBBAA; null for a background it can't read. */
export function ringSamples(background: string, count = RING_SAMPLES): string[] | null {
  const at = ringSampler(background);
  if (!at) return null;
  const out: string[] = [];
  // Sample the middle of each slice so a hard stop on a slice edge lands on the right side.
  for (let i = 0; i < count; i++) out.push(toHex8(at(((i + 0.5) * 360) / count)));
  return out;
}

export interface GameRing { colors: string[]; square: boolean; spin: boolean; gap: boolean; weight: number }

export function gameRing(ring: Ring | null): GameRing | null {
  if (!ring) return null;
  const colors = ringSamples(ring.background);
  if (!colors) return null;
  return { colors, square: ring.square, spin: ring.spin, gap: ring.gap, weight: Math.max(0, Math.min(0.3, ring.weight)) };
}

export interface GameLook {
  ring: GameRing | null;
  shape: string;
  /** Name colours from the profile's name style: 2+ stops for a gradient, 1 for a solid colour, none for the default. */
  nameStops: string[];
  nameFx: string[];
  fxColor: string | null;
}

/**
 * The look the game should draw for this player: the profile's style when it has loaded, else the account's frame.
 * Same rules as the app (profile/render.ts avatarDesc/nameDesc), minus what the game can't draw.
 */
export function gameLook(me: { frame?: string; frame_colors?: string[] } | null, style: ChipStyle | null): GameLook {
  const frame = style?.avatar.frame ?? me?.frame ?? 'none';
  const frameColors = style?.avatar.frameColors ?? (Array.isArray(me?.frame_colors) ? me!.frame_colors! : []);
  const shape = style && GAME_SHAPES.includes(style.avatar.shape) ? style.avatar.shape : 'circle';
  const name = style?.name ?? null;
  const stops = name ? name.colors.map((c) => validHex(c)?.toUpperCase()).filter((c): c is string => !!c) : [];
  let nameStops: string[] = [];
  if (name?.mode === 'gradient' && stops.length >= 2) nameStops = stops;
  else if (name?.mode === 'solid' && stops.length >= 1) nameStops = [stops[0]];
  const nameFx = name ? name.effects.filter((e) => GAME_EFFECTS.includes(e)) : [];
  const fxColor = validHex(name?.effectColor ?? null)?.toUpperCase() ?? null;
  return { ring: gameRing(ringFor(frame, frameColors)), shape, nameStops, nameFx, fxColor };
}
