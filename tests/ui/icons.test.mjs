import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ui, uiDir } from './_ui.mjs';

// icons.js builds SVG with document.createElementNS; a tiny fake DOM records the shapes so their geometry can be measured.
globalThis.document ??= {
  createElementNS: (_ns, tag) => ({
    tag, attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
  }),
};
const { icon } = await ui('icons.js');

// Sample every point an SVG path passes through (M/L/H/V/C/Q/A/Z, absolute and relative); good enough for bounds.
function pathPoints(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const pts = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, ctrl = null;
  const num = () => parseFloat(tokens[i++]);
  const isCmd = (t) => /^[a-zA-Z]$/.test(t);
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (!'CcSsQqTt'.includes(cmd)) ctrl = null;
    switch (cmd.toUpperCase()) {
      case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; pts.push([x, y]); cmd = rel ? 'l' : 'L'; break;
      case 'L': x = ox + num(); y = oy + num(); pts.push([x, y]); break;
      case 'H': x = (rel ? x : 0) + num(); pts.push([x, y]); break;
      case 'V': y = (rel ? y : 0) + num(); pts.push([x, y]); break;
      case 'C': case 'Q': case 'S': case 'T': {
        const C = cmd.toUpperCase();
        const n = C === 'C' || C === 'S' ? 3 : 2;
        const p = [[x, y]];
        // S/T: first control point is the previous one reflected through the current point
        if (C === 'S' || C === 'T') p.push(ctrl ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : [x, y]);
        while (p.length <= n) p.push([ox + num(), oy + num()]);
        ctrl = p[n - 1];
        for (let t = 0; t <= 1; t += 0.05) {
          let q = p;
          while (q.length > 1) q = q.slice(1).map((b, j) => [q[j][0] + (b[0] - q[j][0]) * t, q[j][1] + (b[1] - q[j][1]) * t]);
          pts.push(q[0]);
        }
        [x, y] = p[n];
        break;
      }
      case 'A': {
        let rx = Math.abs(num()), ry = Math.abs(num());
        const rot = (num() * Math.PI) / 180, large = num() !== 0, sweep = num() !== 0;
        const ex = ox + num(), ey = oy + num();
        // SVG arc endpoint -> centre parameterisation (SVG spec F.6.5)
        const cos = Math.cos(rot), sin = Math.sin(rot);
        const dx = (x - ex) / 2, dy = (y - ey) / 2;
        const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
        const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
        if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
        const s = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0,
          (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
        const cx1 = (s * rx * y1) / ry, cy1 = (-s * ry * x1) / rx;
        const cx = cos * cx1 - sin * cy1 + (x + ex) / 2, cy = sin * cx1 + cos * cy1 + (y + ey) / 2;
        const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
        const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
        let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
        if (!sweep && dt > 0) dt -= 2 * Math.PI;
        if (sweep && dt < 0) dt += 2 * Math.PI;
        for (let k = 0; k <= 32; k++) {
          const t = t1 + (dt * k) / 32;
          pts.push([cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]);
        }
        x = ex; y = ey;
        break;
      }
      case 'Z': x = sx; y = sy; pts.push([x, y]); break;
      default: throw new Error(`unsupported path command ${cmd} in ${d}`);
    }
  }
  return pts;
}

function bounds(name) {
  const pts = [];
  for (const s of icon(name).children) {
    const a = s.attrs;
    if (s.tag === 'path') pts.push(...pathPoints(a.d));
    else if (s.tag === 'circle') { const r = +a.r; pts.push([+a.cx - r, +a.cy - r], [+a.cx + r, +a.cy + r]); }
    else if (s.tag === 'rect') pts.push([+a.x, +a.y], [+a.x + +a.width, +a.y + +a.height]);
    else throw new Error(`unsupported shape ${s.tag}`);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// The hand-drawn set keeps geometry inset (about 3.5-20.5) so the 2-unit stroke never reaches the 24-unit box edge.
const LO = 3, HI = 21;
const inset = (name) => {
  const b = bounds(name);
  const r = (v) => Math.round(v * 100) / 100;
  assert.ok(b.minX >= LO && b.minY >= LO && b.maxX <= HI && b.maxY <= HI,
    `${name} spans ${r(b.minX)},${r(b.minY)} - ${r(b.maxX)},${r(b.maxY)}; expected inside ${LO}-${HI}`);
};

test('11.1 settings gear sits inside the same inset box as the other icons', () => inset('settings'));

// Icons drawn past the inset box before #11. Logged as a follow-up in .backlog/items/11-settings-icon/README.md;
// remove a name once its icon is redrawn. Any icon not listed here must stay inside.
const KNOWN_OUTSIDE = new Set(['library', 'lobbies', 'amplifier', 'bell', 'sparkles', 'alert', 'shield', 'github']);
const NAMES = [...fs.readFileSync(new URL('icons.js', uiDir), 'utf8').matchAll(/^ {2}'?([a-z-]+)'?: \[/gm)].map((m) => m[1]);

test('11.2 every other icon stays inside the inset box (except the known list)', () => {
  assert.ok(NAMES.length > 30, 'icon names not found in icons.js');
  const outside = NAMES.filter((n) => n !== 'settings' && !KNOWN_OUTSIDE.has(n)).filter((n) => {
    try { inset(n); return false; } catch { return true; } });
  assert.deepEqual(outside, []);
});

test('11.3 settings icon uses the shared line style', () => {
  const svg = icon('settings', 20);
  assert.equal(svg.attrs.viewBox, '0 0 24 24');
  assert.equal(svg.attrs.width, '20');
  assert.equal(svg.attrs.stroke, 'currentColor');
  assert.equal(svg.attrs['stroke-width'], '2');
  assert.equal(svg.attrs.fill, 'none');
  assert.equal(svg.attrs['stroke-linecap'], 'round');
  assert.equal(svg.attrs['stroke-linejoin'], 'round');
  assert.ok(svg.children.length > 0);
});
