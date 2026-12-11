/**
 * The one renderer for profile looks: name styles, avatars, banners, themes, bios and link chips. Everything is built from
 * descriptors (class names from fixed whitelists plus CSS custom properties holding validated colours and numbers), never from
 * raw CSS or markup. The descriptor functions are pure so they can be tested; the node builders only apply them.
 */
import { h } from '../dom.js';
import { ringFor, validHex } from '../community/format.js';
import {
  ANIMS, BGS, CARDS, CORNERS, EFFECTS, FONTS, GLOWS, HEIGHTS, ORNAMENTS, PATTERNS, SHAPES, SPACINGS, STATUS_STYLES, WEIGHTS,
  httpsUrl, type AvatarStyle, type BannerStyle, type NameStyle, type ThemeStyle,
} from './schema.js';

export interface Desc { classes: string[]; vars: Record<string, string> }

const vals = (list: Array<{ value: string }>): string[] => list.map((x) => x.value);

/* ---------------- whitelists (also used by the tests) ---------------- */

/** Every class a descriptor may produce. */
export const CLASS_WHITELIST: ReadonlySet<string> = new Set<string>([
  'pn', 'pn-clip', 'pn-compact', 'pa', 'pb', 'pt',
  ...vals(FONTS).map((x) => 'pn-font-' + x),
  ...vals(WEIGHTS).map((x) => 'pn-w-' + x),
  ...vals(SPACINGS).map((x) => 'pn-sp-' + x),
  ...vals(EFFECTS).map((x) => 'pn-fx-' + x),
  ...vals(SHAPES).map((x) => 'pa-shape-' + x),
  ...vals(GLOWS).map((x) => 'pa-glow-' + x),
  ...vals(ORNAMENTS).map((x) => 'pa-orn-' + x),
  ...vals(PATTERNS).map((x) => 'pb-pat-' + x),
  ...vals(ANIMS).map((x) => 'pb-anim-' + x),
  ...vals(HEIGHTS).map((x) => 'pb-h-' + x),
  'pb-image', 'pb-tinted', 'pb-dimmed',
  ...vals(CARDS).map((x) => 'pt-card-' + x),
  ...vals(CORNERS).map((x) => 'pt-corner-' + x),
  ...vals(BGS).map((x) => 'pt-bg-' + x),
]);

/** The only custom properties a descriptor may set. */
export const VAR_WHITELIST: ReadonlySet<string> = new Set([
  '--pn-color', '--pn-fill', '--pn-glow', '--pn-edge',
  '--pa-zoom', '--pa-x', '--pa-y', '--pa-glow', '--pa-orn',
  '--pb-bg', '--pb-zoom', '--pb-x', '--pb-y', '--pb-dim', '--pb-tint', '--pb-c1', '--pb-c2',
  '--pt-accent', '--pt-bg1', '--pt-bg2',
]);

/** What a descriptor value may look like: a colour, a number with an optional unit, or a gradient made of those. */
export const VALUE_PATTERN = /^(#[0-9a-f]{6}|-?\d+(\.\d+)?(%|deg)?|(linear-gradient)\(\d{1,3}deg(, #[0-9a-f]{6}){2,4}\))$/;

function color(value: unknown, fallback: string): string { return validHex(value) ?? fallback; }
function gradient(angle: number, stops: string[]): string {
  return 'linear-gradient(' + Math.max(0, Math.min(360, Math.round(angle))) + 'deg, ' + stops.join(', ') + ')';
}

/* ---------------- descriptors ---------------- */

/** Classes and variables for a name. `fallback` is the colour to use when the style has none (the hub's name colour). */
export function nameDesc(n: NameStyle, options: { compact?: boolean; fallback?: string | null } = {}): Desc {
  const compact = !!options.compact;
  const classes = ['pn'];
  const vars: Record<string, string> = {};
  const spacing = compact && n.spacing === 'wider' ? 'wide' : n.spacing;
  classes.push('pn-font-' + n.font, 'pn-w-' + n.weight, 'pn-sp-' + spacing);
  if (compact) classes.push('pn-compact');
  const stops = n.colors.map((x) => color(x, '#41f88d'));
  const effects = n.effects.filter((e) => !(compact && e === 'pulse'));
  const base = n.mode === 'default' ? validHex(options.fallback) ?? null : stops[0];
  if (n.mode === 'gradient' && stops.length >= 2) {
    vars['--pn-fill'] = gradient(n.angle, stops);
    classes.push('pn-clip');
  } else if (n.mode === 'solid') {
    vars['--pn-color'] = stops[0];
    if (effects.includes('shimmer')) { vars['--pn-fill'] = gradient(90, [stops[0], stops[0]]); classes.push('pn-clip'); }
  } else if (base) {
    vars['--pn-color'] = base;
    if (effects.includes('shimmer')) { vars['--pn-fill'] = gradient(90, [base, base]); classes.push('pn-clip'); }
  } else if (effects.includes('shimmer')) {
    vars['--pn-fill'] = gradient(90, ['#41f88d', '#41f88d']);
    classes.push('pn-clip');
  }
  for (const e of effects) classes.push('pn-fx-' + e);
  // A default name with no colour has no brand-green glow either: effects fall back to the inherited text colour in CSS.
  const glow = validHex(n.effectColor) ?? base ?? (n.mode === 'default' ? null : stops[0]);
  if (glow) vars['--pn-glow'] = glow;
  vars['--pn-edge'] = color(n.effectColor, '#0c1a10');
  return { classes, vars };
}

export function avatarDesc(a: AvatarStyle, options: { size?: number } = {}): Desc {
  const classes = ['pa', 'pa-shape-' + a.shape];
  const ring = ringFor(a.frame, a.frameColors);
  const glowColor = a.frameColors[0] ?? (ring ? ringColor(a.frame) : '#41f88d');
  if (a.glow !== 'none') classes.push('pa-glow-' + a.glow);
  const showOrnament = a.ornament !== 'none' && (options.size ?? 100) >= 40;
  if (showOrnament) classes.push('pa-orn-' + a.ornament);
  return {
    classes,
    vars: {
      '--pa-zoom': String(Math.round(a.zoom) / 100),
      '--pa-x': Math.round(a.x) + '%',
      '--pa-y': Math.round(a.y) + '%',
      '--pa-glow': color(glowColor, '#41f88d'),
      '--pa-orn': color(a.ornamentColor ?? a.frameColors[0], '#e8c14b'),
    },
  };
}

function ringColor(frame: string): string {
  const r = ringFor(frame, []);
  const m = r ? /#[0-9a-fA-F]{6}/.exec(r.background) : null;
  return m ? m[0].toLowerCase() : '#41f88d';
}

export function bannerDesc(b: BannerStyle): Desc {
  const classes = ['pb', 'pb-h-' + b.height, 'pb-pat-' + b.pattern, 'pb-anim-' + b.anim];
  const stops = b.colors.map((x) => color(x, '#1f3a2a'));
  const vars: Record<string, string> = {};
  // The base fill shows on its own, and behind a picture (so transparent pictures reveal it, and the
  // two layer together). A gradient base is used whenever there are 2+ stops and the fill is not plain colour.
  if (b.mode !== 'color' && stops.length >= 2) vars['--pb-bg'] = gradient(b.angle, stops);
  else vars['--pb-bg'] = stops[0];
  vars['--pb-c1'] = stops[0];
  vars['--pb-c2'] = stops[1] ?? stops[0];
  if (b.mode === 'image') {
    classes.push('pb-image');
    vars['--pb-zoom'] = String(Math.round(b.imgZoom) / 100);
    vars['--pb-x'] = Math.round(b.imgX) + '%';
    vars['--pb-y'] = Math.round(b.imgY) + '%';
  }
  if (b.dim > 0) { classes.push('pb-dimmed'); vars['--pb-dim'] = String(Math.round(b.dim) / 100); }
  if (b.tint) { classes.push('pb-tinted'); vars['--pb-tint'] = color(b.tint, '#000000'); }
  return { classes, vars };
}

export function themeDesc(t: ThemeStyle, options: { fallbackAccent?: string | null } = {}): Desc {
  const classes = ['pt', 'pt-card-' + t.card, 'pt-corner-' + t.corner, 'pt-bg-' + t.bg];
  const vars: Record<string, string> = {};
  const accent = t.accent ?? validHex(options.fallbackAccent);
  if (accent) vars['--pt-accent'] = accent;
  const bg = t.bgColors.map((x) => color(x, '#101a14'));
  vars['--pt-bg1'] = bg[0];
  vars['--pt-bg2'] = bg[1] ?? bg[0];
  return { classes, vars };
}

export function applyDesc(node: HTMLElement, desc: Desc): void {
  for (const name of desc.classes) if (CLASS_WHITELIST.has(name)) node.classList.add(name);
  for (const [key, value] of Object.entries(desc.vars)) if (VAR_WHITELIST.has(key) && VALUE_PATTERN.test(value)) node.style.setProperty(key, value);
}

/** Take away every class and variable a descriptor may have set (before restyling the same node). */
export function clearDesc(node: HTMLElement): void {
  for (const name of [...node.classList]) if (CLASS_WHITELIST.has(name)) node.classList.remove(name);
  for (const key of VAR_WHITELIST) node.style.removeProperty(key);
}

/* ---------------- names ---------------- */

/** Style an existing element as a name. The legacy hub colour is kept when the extended style has no colour. */
export function styleName(node: HTMLElement, name: NameStyle | null, options: { compact?: boolean; legacy?: { color?: string; background?: string } | null } = {}): void {
  clearDesc(node);
  node.style.removeProperty('color');
  node.style.removeProperty('background');
  node.style.removeProperty('background-clip');
  node.style.removeProperty('-webkit-background-clip');
  const legacy = options.legacy ?? null;
  if (!name) { applyLegacy(node, legacy); return; }
  let fallback: string | null = null;
  if (name.mode === 'default') {
    if (legacy && legacy.background) {
      applyLegacy(node, legacy);
      const desc = nameDesc(name, options);
      applyDesc(node, { classes: desc.classes.filter((x) => x !== 'pn-clip'), vars: desc.vars });
      return;
    }
    fallback = legacy && legacy.color ? legacy.color : null;
  }
  applyDesc(node, nameDesc(name, { compact: options.compact, fallback }));
}

function applyLegacy(node: HTMLElement, legacy: { color?: string; background?: string } | null): void {
  if (!legacy) return;
  if (legacy.color) node.style.color = legacy.color;
  if (legacy.background) {
    node.style.background = legacy.background;
    node.style.setProperty('-webkit-background-clip', 'text');
    node.style.backgroundClip = 'text';
    node.style.color = 'transparent';
  }
}

/* ---------------- avatars ---------------- */

const PALETTE = ['#c63ed8', '#41f88d', '#3ce6e6', '#ff9a3c', '#4d8dff', '#ff7ac8', '#b6ff3c', '#9a5cff'];

/** A stable colour for the initials badge, from the name. */
export function fallbackColor(name: string): string {
  let sum = 0;
  for (const ch of name) sum = (sum * 31 + ch.codePointAt(0)!) >>> 0;
  return PALETTE[sum % PALETTE.length];
}

/** The 200x200 drawing space of an ornament: the avatar fills the middle (50 to 150), the ornament sits around it. */
const SVG_NS = 'http://www.w3.org/2000/svg';

function star(cx: number, cy: number, outer: number, inner: number, points: number): string {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / points) * i - Math.PI / 2;
    out.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1));
  }
  return out.join(' ');
}

type Shape = { tag: string; attrs: Record<string, string> };

// #14: ornaments redrawn. Every piece is the ornament colour with a shade and a highlight on top (so one colour
// still reads as a lit, solid object), one outline weight, and a light idle motion (orn-* classes, styles/profile.css;
// off under reduced motion). The drawing space and ids are unchanged.
const INK = '#0c1a10';
const FILL = { fill: 'var(--pa-orn)', stroke: INK, 'stroke-width': '2.5', 'stroke-linejoin': 'round' };
const SHADE = { fill: '#000', opacity: '0.22' };
const SHINE = { fill: '#fff', opacity: '0.4' };
const SHINE_LINE = { fill: 'none', stroke: '#fff', opacity: '0.5', 'stroke-width': '2.5', 'stroke-linecap': 'round' };
const GEM = { fill: '#f9ffe4', stroke: INK, 'stroke-width': '2' };
const SPARKLE = 'M0,-12 C1,-4 4,-1 12,0 C4,1 1,4 0,12 C-1,4 -4,1 -12,0 C-4,-1 -1,-4 0,-12 Z';

function wreath(): Shape[] {
  const shapes: Shape[] = [];
  for (let k = 0; k < 9; k++) {
    for (const side of [-1, 1]) {
      const theta = ((20 + k * 17) * Math.PI) / 180;
      const x = (100 + side * 62 * Math.sin(theta)).toFixed(1);
      const y = (100 + 62 * Math.cos(theta)).toFixed(1);
      const rot = 'rotate(' + Math.round(-side * (20 + k * 17)) + ' ' + x + ' ' + y + ')';
      shapes.push({ tag: 'ellipse', attrs: { cx: x, cy: y, rx: '11', ry: '5', transform: rot, ...FILL, 'stroke-width': '1.5' } });
      // every other leaf darker, and a vein down each
      if (k % 2 === 1) shapes.push({ tag: 'ellipse', attrs: { cx: x, cy: y, rx: '11', ry: '5', transform: rot, ...SHADE } });
      shapes.push({ tag: 'line', attrs: { x1: (Number(x) - 8).toFixed(1), y1: y, x2: (Number(x) + 8).toFixed(1), y2: y, transform: rot, stroke: INK, opacity: '0.35', 'stroke-width': '1' } });
    }
  }
  // berries where the two sides meet at the bottom
  for (const [cx, cy] of [[92, 166], [100, 170], [108, 166]]) shapes.push({ tag: 'circle', attrs: { cx: String(cx), cy: String(cy), r: '4', fill: '#ff4d6d', stroke: INK, 'stroke-width': '1.5' } });
  return shapes;
}

function sparkle(x: number, y: number, scale: number, delay: number): Shape[] {
  const t = 'translate(' + x + ' ' + y + ') scale(' + scale + ')';
  return [
    { tag: 'path', attrs: { d: SPARKLE, transform: t, ...FILL, class: 'orn-twinkle', style: 'animation-delay:' + delay + 's' } },
    { tag: 'circle', attrs: { cx: String(x), cy: String(y), r: String(2.5 * scale), fill: '#fff', class: 'orn-twinkle', style: 'animation-delay:' + delay + 's' } },
  ];
}

export const ORNAMENT_SHAPES: Record<string, Shape[]> = {
  crown: [
    { tag: 'path', attrs: { d: 'M60,60 L58,22 L80,40 L100,8 L120,40 L142,22 L140,60 Z', ...FILL } },
    { tag: 'path', attrs: { d: 'M100,8 L120,40 L142,22 L140,60 L100,60 Z', ...SHADE } },
    { tag: 'path', attrs: { d: 'M62,54 L61,30 M82,44 L99,16', ...SHINE_LINE } },
    { tag: 'rect', attrs: { x: '58', y: '48', width: '84', height: '13', rx: '3', ...FILL } },
    { tag: 'rect', attrs: { x: '58', y: '55', width: '84', height: '6', rx: '2', ...SHADE } },
    { tag: 'circle', attrs: { cx: '58', cy: '20', r: '5', ...GEM } },
    { tag: 'circle', attrs: { cx: '100', cy: '7', r: '5.5', ...GEM } },
    { tag: 'circle', attrs: { cx: '142', cy: '20', r: '5', ...GEM } },
    { tag: 'path', attrs: { d: 'M100,47 L106,54 L100,61 L94,54 Z', fill: '#ff4d6d', stroke: INK, 'stroke-width': '2' } },
    { tag: 'circle', attrs: { cx: '79', cy: '54.5', r: '3', fill: '#4dc8ff', stroke: INK, 'stroke-width': '1.5' } },
    { tag: 'circle', attrs: { cx: '121', cy: '54.5', r: '3', fill: '#4dc8ff', stroke: INK, 'stroke-width': '1.5' } },
  ],
  halo: [
    { tag: 'ellipse', attrs: { cx: '100', cy: '26', rx: '38', ry: '10', fill: 'none', stroke: INK, 'stroke-width': '11', class: 'orn-float' } },
    { tag: 'ellipse', attrs: { cx: '100', cy: '26', rx: '38', ry: '10', fill: 'none', stroke: 'var(--pa-orn)', 'stroke-width': '7', class: 'orn-float' } },
    { tag: 'path', attrs: { d: 'M68,22 C80,16 120,16 132,22', ...SHINE_LINE, class: 'orn-float' } },
  ],
  ears: [
    { tag: 'path', attrs: { d: 'M52,76 C50,52 52,30 58,14 C72,24 88,38 98,52 Z', ...FILL } },
    { tag: 'path', attrs: { d: 'M148,76 C150,52 148,30 142,14 C128,24 112,38 102,52 Z', ...FILL } },
    { tag: 'path', attrs: { d: 'M62,62 C61,48 62,38 65,30 C73,37 80,44 86,51 Z', fill: '#ff9ac8', stroke: INK, 'stroke-width': '1.5', opacity: '0.9' } },
    { tag: 'path', attrs: { d: 'M138,62 C139,48 138,38 135,30 C127,37 120,44 114,51 Z', fill: '#ff9ac8', stroke: INK, 'stroke-width': '1.5', opacity: '0.9' } },
    { tag: 'path', attrs: { d: 'M148,76 C150,52 148,30 142,14 C146,40 140,60 128,70 Z', ...SHADE } },
    { tag: 'path', attrs: { d: 'M55,60 C54,44 56,30 59,20', ...SHINE_LINE } },
  ],
  horns: [
    { tag: 'path', attrs: { d: 'M68,62 C40,54 34,22 54,4 C54,28 72,38 86,50 Z', ...FILL } },
    { tag: 'path', attrs: { d: 'M132,62 C160,54 166,22 146,4 C146,28 128,38 114,50 Z', ...FILL } },
    { tag: 'path', attrs: { d: 'M132,62 C160,54 166,22 146,4 C150,26 146,44 120,56 Z', ...SHADE } },
    { tag: 'path', attrs: { d: 'M58,46 L70,40 M52,32 L62,28 M51,18 L57,16 M142,46 L130,40 M148,32 L138,28 M149,18 L143,16', fill: 'none', stroke: INK, opacity: '0.45', 'stroke-width': '2', 'stroke-linecap': 'round' } },
    { tag: 'path', attrs: { d: 'M50,40 C46,28 48,18 53,10', ...SHINE_LINE } },
  ],
  sparkles: [...sparkle(40, 48, 1.1, 0), ...sparkle(164, 66, 0.85, 0.7), ...sparkle(154, 160, 1.2, 1.3), ...sparkle(44, 152, 0.75, 1.9), ...sparkle(100, 14, 0.6, 0.35)],
  antenna: [
    { tag: 'path', attrs: { d: 'M84,56 C80,42 74,32 68,22 M116,56 C120,42 126,32 132,22', fill: 'none', stroke: INK, 'stroke-width': '7.5', 'stroke-linecap': 'round' } },
    { tag: 'path', attrs: { d: 'M84,56 C80,42 74,32 68,22 M116,56 C120,42 126,32 132,22', fill: 'none', stroke: 'var(--pa-orn)', 'stroke-width': '4', 'stroke-linecap': 'round' } },
    { tag: 'circle', attrs: { cx: '67', cy: '17', r: '9', ...FILL, class: 'orn-pulse' } },
    { tag: 'circle', attrs: { cx: '133', cy: '17', r: '9', ...FILL, class: 'orn-pulse', style: 'animation-delay:0.6s' } },
    { tag: 'circle', attrs: { cx: '64', cy: '14', r: '3', ...SHINE } },
    { tag: 'circle', attrs: { cx: '130', cy: '14', r: '3', ...SHINE } },
  ],
  wreath: wreath(),
  flame: [
    { tag: 'path', attrs: { d: 'M100,2 C116,20 128,32 116,56 C110,46 105,46 100,50 C95,46 90,46 84,56 C72,32 84,20 100,2 Z', ...FILL, class: 'orn-flicker' } },
    { tag: 'path', attrs: { d: 'M100,22 C108,32 112,40 106,52 C103,48 101,48 100,50 C99,48 97,48 94,52 C88,40 92,32 100,22 Z', fill: '#fff3b0', opacity: '0.9', class: 'orn-flicker', style: 'animation-delay:0.2s' } },
    { tag: 'path', attrs: { d: 'M68,20 C78,30 84,38 78,54 C74,48 70,48 66,52 C60,40 62,30 68,20 Z', ...FILL, class: 'orn-flicker', style: 'animation-delay:0.4s' } },
    { tag: 'path', attrs: { d: 'M132,20 C142,30 146,40 140,52 C136,48 132,48 128,52 C122,38 126,30 132,20 Z', ...FILL, class: 'orn-flicker', style: 'animation-delay:0.65s' } },
  ],
  star: [
    { tag: 'polygon', attrs: { points: star(100, 26, 25, 11, 5), ...FILL, class: 'orn-spin-slow' } },
    { tag: 'polygon', attrs: { points: star(100, 26, 12, 5, 5), ...SHINE, class: 'orn-spin-slow' } },
    ...sparkle(130, 12, 0.45, 0.5),
    ...sparkle(70, 40, 0.4, 1.2),
  ],
};

export function ornamentSvg(id: string): SVGSVGElement | null {
  const shapes = ORNAMENT_SHAPES[id];
  if (!shapes) return null;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  svg.setAttribute('class', 'pa-ornament');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    for (const [k, v] of Object.entries(shape.attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}

export interface AvatarOptions {
  username: string;
  /** The hub's frame and frame colours; the extended style's own win when there is one. */
  frame: string;
  frameColors: string[];
  nameColor?: string | null;
  avatarPath: string | null;
  size?: number;
  style?: AvatarStyle | null;
  /** Presence to draw a status marker for ('online', 'lobby', 'editing', 'game'); nothing for offline or unknown. */
  presence?: string | null;
  load?: (path: string) => Promise<string | null>;
  /** An image that is already loaded (a blob: URL), for the live preview. */
  src?: string | null;
}

function initial(name: string): string {
  const ch = [...String(name || '').trim()][0];
  return ch ? ch.toUpperCase() : '?';
}

/** Rebuilds an avatar's frame, shape and extras in place (used when a profile arrives after the first paint). */
export function avatarNode(o: AvatarOptions): HTMLElement {
  const root = h('span', { className: 'pavatar' });
  paintAvatar(root, o);
  return root;
}

export function paintAvatar(root: HTMLElement, o: AvatarOptions): void {
  const size = o.size ?? 36;
  const style = o.style ?? null;
  const frame = style ? style.frame : o.frame;
  const colors = style ? style.frameColors : o.frameColors;
  const ring = ringFor(frame, colors);
  clearDesc(root);
  root.className = 'pavatar' + (ring ? ' has-ring' : '') + (ring && ring.square && (!style || style.shape === 'circle') ? ' is-square' : '');
  root.replaceChildren();
  root.style.setProperty('--av', size + 'px');
  if (style) applyDesc(root, avatarDesc(style, { size }));
  if (ring) {
    root.style.setProperty('--ring', ring.background);
    root.style.setProperty('--ring-w', Math.max(2, Math.round(size * ring.weight)) + 'px');
    if (ring.gap) root.classList.add('has-gap');
    if (ring.spin) root.classList.add('is-spin');
    if (ring.mask) { root.style.setProperty('--ring-mask', ring.mask); root.classList.add('has-mask'); }
    else root.style.removeProperty('--ring-mask');
    root.appendChild(h('span', { className: 'pavatar-ring' }, h('span', { className: 'pavatar-ring-fill' })));
  } else {
    root.style.removeProperty('--ring');
    root.style.removeProperty('--ring-mask');
  }
  const face = h('span', { className: 'pavatar-face', attrs: { role: 'img', 'aria-label': o.username } });
  face.style.setProperty('--face', validHex(o.nameColor) || fallbackColor(o.username));
  face.appendChild(h('span', { className: 'pavatar-initial', text: initial(o.username) }));
  root.appendChild(face);
  const attach = (url: string | null): void => {
    if (!url || !root.contains(face)) return;
    const image = h('img', { attrs: { src: url, alt: '', decoding: 'async', draggable: 'false' } });
    image.addEventListener('error', () => image.remove());
    face.appendChild(image);
  };
  if (o.src) attach(o.src);
  else if (o.avatarPath && o.load) void o.load(o.avatarPath).then(attach);
  if (style && style.ornament !== 'none' && size >= 40) {
    const svg = ornamentSvg(style.ornament);
    if (svg) root.appendChild(svg);
  }
  const state = o.presence && o.presence !== 'offline' ? o.presence : null;
  if (state && (!style || style.status !== 'none')) {
    const kind = style ? style.status : 'dot';
    const live = ['online', 'lobby', 'editing', 'game'].includes(state) ? state : 'online';
    root.appendChild(h('span', { className: 'pa-status pa-st-' + kind + ' pa-on-' + live, attrs: { 'aria-hidden': 'true' } }));
  }
}

/* ---------------- banners ---------------- */

export const SAFE_IMAGE = /^(blob:[A-Za-z0-9:/._-]{1,200}|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]{1,2000000})$/;

/** A banner: colour or gradient (or a picture, when `imageUrl` is a safe blob/data URL), pattern, animation, dim and tint. */
export function bannerNode(style: BannerStyle, imageUrl: string | null): HTMLElement {
  const root = h('div', { className: 'profile-banner' });
  paintBanner(root, style, imageUrl);
  return root;
}

export function paintBanner(root: HTMLElement, style: BannerStyle, imageUrl: string | null): void {
  clearDesc(root);
  root.className = 'profile-banner';
  root.style.removeProperty('--pb-img');
  root.replaceChildren();
  applyDesc(root, bannerDesc(style));
  root.appendChild(h('div', { className: 'pb-base' }));
  if (style.mode === 'image' && imageUrl && SAFE_IMAGE.test(imageUrl)) {
    root.style.setProperty('--pb-img', 'url("' + imageUrl + '")');
    root.appendChild(h('div', { className: 'pb-img' }));
  }
  root.appendChild(h('div', { className: 'pb-layer pb-pattern' }));
  root.appendChild(h('div', { className: 'pb-layer pb-motion' }));
  root.appendChild(h('div', { className: 'pb-layer pb-shade' }));
}

/* ---------------- bio ---------------- */

export type BioNode =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'b' | 'i'; c: BioNode[] }
  | { t: 'a'; href: string; c: BioNode[] };

const TOKEN_SOURCE = /\[([^\]\n]{1,100})\]\((https:\/\/[^\s)]{1,192})\)|\*\*([^\n]+?)\*\*|\*([^*\n]+?)\*|(https:\/\/[^\s<>"'`\\{}|^]{4,192})/;

function parseInline(text: string, depth: number): BioNode[] {
  const out: BioNode[] = [];
  let last = 0;
  // A fresh regex per call: the inner calls for bold and italic must not disturb this scan's position.
  const token = new RegExp(TOKEN_SOURCE.source, 'g');
  for (let m = token.exec(text); m; m = token.exec(text)) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    last = m.index + m[0].length;
    if (m[1] !== undefined) {
      const href = httpsUrl(m[2]);
      if (href) out.push({ t: 'a', href, c: [{ t: 'text', v: m[1] }] });
      else out.push({ t: 'text', v: m[0] });
    } else if (m[3] !== undefined) {
      out.push({ t: 'b', c: depth < 2 ? parseInline(m[3], depth + 1) : [{ t: 'text', v: m[3] }] });
    } else if (m[4] !== undefined) {
      out.push({ t: 'i', c: depth < 2 ? parseInline(m[4], depth + 1) : [{ t: 'text', v: m[4] }] });
    } else if (m[5] !== undefined) {
      // A bare link: trailing punctuation belongs to the sentence.
      const trail = /[.,;:!?)\]]+$/.exec(m[5]);
      const raw = trail ? m[5].slice(0, m[5].length - trail[0].length) : m[5];
      const href = httpsUrl(raw);
      if (href) { out.push({ t: 'a', href, c: [{ t: 'text', v: raw }] }); if (trail) out.push({ t: 'text', v: trail[0] }); }
      else out.push({ t: 'text', v: m[5] });
    }
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

/** The safe formatting: **bold**, *italic*, [text](https://link), bare https links and line breaks. Everything else stays literal text. */
export function parseBio(text: string): BioNode[] {
  const out: BioNode[] = [];
  const lines = String(text || '').split('\n');
  lines.forEach((line, i) => {
    if (i > 0) out.push({ t: 'br' });
    out.push(...parseInline(line, 0));
  });
  return out;
}

/** The bio as plain text (what the hub stores): markers dropped, links as "text (url)". */
export function bioPlainText(text: string): string {
  const flat = (nodes: BioNode[]): string => nodes.map((n) => {
    if (n.t === 'text') return n.v;
    if (n.t === 'br') return '\n';
    if (n.t === 'a') {
      const label = flat(n.c);
      return label === n.href ? label : label + ' (' + n.href + ')';
    }
    return flat(n.c);
  }).join('');
  return flat(parseBio(text));
}

export function bioNodes(text: string, open: (href: string) => void): Node[] {
  const build = (nodes: BioNode[]): Node[] => nodes.map((n): Node => {
    switch (n.t) {
      case 'text': return document.createTextNode(n.v);
      case 'br': return document.createElement('br');
      case 'a': {
        const a = h('a', { className: 'bio-link', attrs: { href: n.href, rel: 'noopener noreferrer' }, title: n.href }, ...build(n.c));
        a.addEventListener('click', (event) => { event.preventDefault(); open(n.href); });
        return a;
      }
      case 'b': return h('strong', {}, ...build(n.c));
      default: return h('em', {}, ...build(n.c));
    }
  });
  return build(parseBio(text));
}

/* ---------------- links ---------------- */

export interface LinkInfo { id: string; label: string; mark: string; color: string }

const SITES: Array<[string[], LinkInfo]> = [
  [['youtube.com', 'youtu.be'], { id: 'youtube', label: 'YouTube', mark: 'YT', color: '#ff3b3b' }],
  [['discord.gg', 'discord.com', 'discordapp.com'], { id: 'discord', label: 'Discord', mark: 'DC', color: '#6a74ff' }],
  [['patreon.com'], { id: 'patreon', label: 'Patreon', mark: 'PA', color: '#ff7a59' }],
  [['github.com'], { id: 'github', label: 'GitHub', mark: 'GH', color: '#b8bcc4' }],
  [['twitch.tv'], { id: 'twitch', label: 'Twitch', mark: 'TV', color: '#a970ff' }],
  [['twitter.com', 'x.com'], { id: 'x', label: 'X', mark: 'X', color: '#e6e6e6' }],
  [['ko-fi.com'], { id: 'kofi', label: 'Ko-fi', mark: 'KF', color: '#4fc3f7' }],
  [['steamcommunity.com', 'steampowered.com'], { id: 'steam', label: 'Steam', mark: 'ST', color: '#66c0f4' }],
  [['reddit.com'], { id: 'reddit', label: 'Reddit', mark: 'RD', color: '#ff6a33' }],
  [['bsky.app'], { id: 'bluesky', label: 'Bluesky', mark: 'BS', color: '#4d9dff' }],
  [['itch.io'], { id: 'itch', label: 'itch.io', mark: 'IT', color: '#ff5d6c' }],
  [['tiktok.com'], { id: 'tiktok', label: 'TikTok', mark: 'TT', color: '#3ce6e6' }],
  [['instagram.com'], { id: 'instagram', label: 'Instagram', mark: 'IG', color: '#ff6fb5' }],
  [['speedrun.com'], { id: 'speedrun', label: 'speedrun.com', mark: 'SR', color: '#ffe14d' }],
];

/** The service a link points at (matched on the exact host or a subdomain, never on a substring), or a generic link. */
export function linkInfo(url: string): LinkInfo {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { /* generic */ }
  for (const [hosts, info] of SITES) {
    if (hosts.some((d) => host === d || host.endsWith('.' + d))) return info;
  }
  return { id: 'web', label: host.replace(/^www\./, '') || 'Link', mark: 'WW', color: '#41f88d' };
}

// The linked site's own icon, fetched by the app (site.icon) and kept as one blob URL per host.
const siteIcons = new Map<string, Promise<string | null>>();
export function siteIconUrl(url: string): Promise<string | null> {
  let host = '';
  try { const u = new URL(url); if (u.protocol !== 'https:') return Promise.resolve(null); host = u.hostname.toLowerCase(); } catch { return Promise.resolve(null); }
  let pending = siteIcons.get(host);
  if (!pending) {
    const bridge = (window as unknown as { recharge?: { call(cmd: string, args: unknown): Promise<{ mime?: string; data?: string | null }> } }).recharge;
    pending = !bridge ? Promise.resolve(null) : bridge.call('site.icon', { url: 'https://' + host + '/' }).then((r) => {
      if (!r || !r.data || !r.mime) return null;
      const raw = atob(r.data);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    }, () => null);
    siteIcons.set(host, pending);
  }
  return pending;
}

/** Swaps a link's lettered mark for the site's own icon once (and if) it loads. */
export function applySiteIcon(mark: HTMLElement, url: string): void {
  void siteIconUrl(url).then((src) => {
    if (!src) return;
    const img = h('img', { className: 'plink-logo', attrs: { alt: '', src, decoding: 'async' } });
    img.addEventListener('load', () => { mark.replaceChildren(img); mark.classList.add('has-logo'); }, { once: true });
  });
}

export function linkChip(link: { url: string; label: string }, open: (href: string) => void): HTMLElement {
  const info = linkInfo(link.url);
  const a = h('a', { className: 'plink', attrs: { href: link.url, rel: 'noopener noreferrer' }, title: link.url });
  const ic = h('span', { className: 'plink-ic', text: info.mark });
  ic.style.setProperty('--ic', info.color);
  applySiteIcon(ic, link.url);
  a.append(ic, h('span', { className: 'plink-text', text: link.label || info.label }));
  a.addEventListener('click', (event) => { event.preventDefault(); open(link.url); });
  return a;
}
