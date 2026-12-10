/**
 * #15: modular avatar frames. A frame is built from parts (pattern, thickness, gap, motion) and its colours, instead
 * of being one of a fixed list. The parts are written into the frame id so nothing else in the profile changes:
 *   m-<pattern>-<thin|normal|thick>[-gap][-spin]      e.g. m-dashed-thick-gap-spin
 * Mirrors Recharge.Server/ProfileSchema.cs (ModularFrameIds). The hub only knows its own ids: hubFrame() picks the
 * closest one of those. DOM-free.
 */

export const FRAME_PATTERNS = [
  { value: 'solid', label: 'Solid', colors: 1 },
  { value: 'gradient', label: 'Gradient', colors: 2 },
  { value: 'half', label: 'Halves', colors: 2 },
  { value: 'stripes', label: 'Stripes', colors: 2 },
  { value: 'dashed', label: 'Dashes', colors: 1 },
  { value: 'dotted', label: 'Dots', colors: 1 },
  { value: 'segments', label: 'Segments', colors: 1 },
  { value: 'arc', label: 'Arc', colors: 1 },
  { value: 'comet', label: 'Comet', colors: 1 },
] as const;
export type FramePattern = (typeof FRAME_PATTERNS)[number]['value'];

export const FRAME_WEIGHTS = [
  { value: 'thin', label: 'Thin', weight: 0.06 },
  { value: 'normal', label: 'Normal', weight: 0.09 },
  { value: 'thick', label: 'Thick', weight: 0.14 },
] as const;
export type FrameWeight = (typeof FRAME_WEIGHTS)[number]['value'];

export interface FrameParts { pattern: FramePattern; weight: FrameWeight; gap: boolean; spin: boolean }

export const DEFAULT_PARTS: FrameParts = { pattern: 'solid', weight: 'normal', gap: false, spin: false };

const PATTERN_IDS = FRAME_PATTERNS.map((p) => p.value) as readonly string[];
const WEIGHT_IDS = FRAME_WEIGHTS.map((w) => w.value) as readonly string[];

export function isModularFrame(id: string): boolean {
  return parseFrame(id) !== null;
}

export function frameId(parts: FrameParts): string {
  return 'm-' + parts.pattern + '-' + parts.weight + (parts.gap ? '-gap' : '') + (parts.spin ? '-spin' : '');
}

/** The parts of a modular id, or null for anything else (strictly the grammar above, in that order). */
export function parseFrame(id: string): FrameParts | null {
  const m = /^m-([a-z]+)-([a-z]+)(-gap)?(-spin)?$/.exec(id);
  if (!m || !PATTERN_IDS.includes(m[1]) || !WEIGHT_IDS.includes(m[2])) return null;
  return { pattern: m[1] as FramePattern, weight: m[2] as FrameWeight, gap: !!m[3], spin: !!m[4] };
}

/** Every modular id, for whitelists. */
export function allModularIds(): string[] {
  const out: string[] = [];
  for (const p of FRAME_PATTERNS) for (const w of FRAME_WEIGHTS) for (const gap of [false, true]) for (const spin of [false, true])
    out.push(frameId({ pattern: p.value, weight: w.value, gap, spin }));
  return out;
}

export function modularColorCount(id: string): number {
  const parts = parseFrame(id);
  return parts ? FRAME_PATTERNS.find((p) => p.value === parts.pattern)!.colors : 0;
}

export interface PartsRing { background: string; square: boolean; spin: boolean; weight: number; gap: boolean }

/** The ring for a modular id; c1/c2 are already validated hex colours. */
export function modularRing(id: string, c1: string, c2: string): PartsRing | null {
  const parts = parseFrame(id);
  if (!parts) return null;
  const weight = FRAME_WEIGHTS.find((w) => w.value === parts.weight)!.weight + (parts.gap ? 0.04 : 0);
  let background: string;
  switch (parts.pattern) {
    case 'solid': background = c1; break;
    // A turning linear gradient would jump; spun gradients go round instead.
    case 'gradient': background = parts.spin ? 'conic-gradient(' + c1 + ', ' + c2 + ', ' + c1 + ')' : 'linear-gradient(135deg, ' + c1 + ', ' + c2 + ')'; break;
    case 'half': background = 'conic-gradient(' + c1 + ' 0 180deg, ' + c2 + ' 180deg 360deg)'; break;
    case 'stripes': background = 'repeating-conic-gradient(' + c1 + ' 0 15deg, ' + c2 + ' 15deg 30deg)'; break;
    case 'dashed': background = 'repeating-conic-gradient(' + c1 + ' 0 18deg, transparent 18deg 30deg)'; break;
    case 'dotted': background = 'repeating-conic-gradient(' + c1 + ' 0 6deg, transparent 6deg 18deg)'; break;
    case 'segments': background = 'repeating-conic-gradient(' + c1 + ' 0 40deg, transparent 40deg 45deg)'; break;
    case 'arc': background = 'conic-gradient(' + c1 + ' 0 90deg, transparent 90deg 360deg)'; break;
    case 'comet': background = 'conic-gradient(transparent, ' + c1 + ')'; break;
  }
  return { background, square: false, spin: parts.spin, weight: Math.round(weight * 100) / 100, gap: parts.gap };
}

/** The closest frame the hub knows, for clients that only read the hub's profile. */
export function hubFrame(id: string): string {
  const p = parseFrame(id);
  if (!p) return id;
  switch (p.pattern) {
    case 'solid': return p.gap ? 's-inner' : p.weight === 'thick' ? 's-thick' : 's-ring';
    case 'gradient': return p.spin ? 's-spin-gradient' : p.gap ? 's-double' : 's-gradient';
    case 'half': return 's-half';
    case 'stripes': return 's-stripes';
    case 'dashed': return p.spin ? 's-spin-dashed' : 's-dashed';
    case 'dotted': return 's-dotted';
    case 'segments': return p.spin ? 's-spin-segments' : 's-segments';
    case 'arc': return 's-spin-arc';
    case 'comet': return 's-spin-comet';
  }
}

/** Seed the builder from any frame: a modular id gives its parts; the old s-* frames give their nearest parts. */
export function partsOf(id: string): FrameParts {
  const p = parseFrame(id);
  if (p) return p;
  const legacy: Record<string, Partial<FrameParts>> = {
    's-ring': {}, 's-thick': { weight: 'thick' }, 's-inner': { gap: true }, 's-double': { pattern: 'gradient', gap: true },
    's-gradient': { pattern: 'gradient' }, 's-half': { pattern: 'half' }, 's-stripes': { pattern: 'stripes' },
    's-dashed': { pattern: 'dashed' }, 's-dotted': { pattern: 'dotted' }, 's-segments': { pattern: 'segments' },
    's-spin-arc': { pattern: 'arc', spin: true }, 's-spin-comet': { pattern: 'comet', spin: true },
    's-spin-dashed': { pattern: 'dashed', spin: true }, 's-spin-segments': { pattern: 'segments', spin: true },
    's-spin-gradient': { pattern: 'gradient', spin: true },
  };
  return { ...DEFAULT_PARTS, ...(legacy[id] ?? {}) };
}
