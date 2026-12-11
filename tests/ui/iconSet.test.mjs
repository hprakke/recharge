import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ui, uiDir } from './_ui.mjs';

// icons.js builds SVG with document.createElementNS; a tiny fake DOM records what it builds.
globalThis.document ??= {
  createElementNS: (_ns, tag) => ({
    tag, attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
  }),
};
const { icon } = await ui('icons.js');
const NAMES = [...fs.readFileSync(new URL('icons.js', uiDir), 'utf8').matchAll(/^ {2}'?([a-z-]+)'?: \[/gm)].map((m) => m[1]);

// The pixel set: each path is a list of axis-aligned pixel rectangles "M x y h w v h h -w z".
const RECT = /M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z/g;

test('Y1.1 the icon table lists every icon the app asks for', () => {
  const src = fileURLToPath(new URL('../../next/src/Recharge.App/ui-src/', import.meta.url));
  const used = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      // the Amplifier editors draw their own toolbar icons
      if (entry.isDirectory()) { if (!/^amp/.test(entry.name)) walk(full); continue; }
      if (!entry.name.endsWith('.ts') || entry.name === 'icons.ts') continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const m of text.matchAll(/\bicon\(\s*'([a-z-]+)'|\bicon:\s*'([a-z-]+)'/g)) used.add(m[1] || m[2]);
    }
  };
  walk(src);
  assert.ok(used.size > 20, 'icon uses not found in ui-src');
  assert.deepEqual([...used].filter((n) => !NAMES.includes(n)).sort(), []);
});

test('Y1.2 every icon renders a valid svg on the shared 24-unit viewBox', () => {
  assert.ok(NAMES.length >= 40, 'icon names not found in icons.js');
  for (const name of NAMES) {
    const svg = icon(name, 16);
    assert.equal(svg.tag, 'svg', name);
    assert.equal(svg.attrs.viewBox, '0 0 24 24', name);
    assert.equal(svg.attrs.width, '16', name);
    assert.equal(svg.attrs.height, '16', name);
    assert.equal(svg.attrs['aria-hidden'], 'true', name);
    assert.ok(svg.children.length > 0, `${name} has no shapes`);
  }
});

test('Y1.3 every glyph is a non-empty pixel path coloured with currentColor, inside the 3-21 inset', () => {
  for (const name of NAMES) {
    for (const shape of icon(name).children) {
      assert.equal(shape.tag, 'path', name);
      const d = shape.attrs.d;
      assert.ok(d && d.trim().length > 0, `${name} has an empty path`);
      assert.equal(shape.attrs.fill, 'currentColor', name);
      assert.equal(shape.attrs.stroke, 'none', name);
      const rects = [...d.matchAll(RECT)];
      assert.equal(rects.map((m) => m[0]).join(''), d, `${name} path is not made of pixel rectangles`);
      for (const [, x, y, w, h, w2] of rects.map((m) => m.map(Number))) {
        assert.ok(w > 0 && h > 0 && w === w2, `${name} has a malformed pixel run`);
        assert.ok(x >= 3 && y >= 3 && x + w <= 21 && y + h <= 21, `${name} leaves the inset box`);
      }
    }
  }
});

test('Y1.4 icons are distinct, apart from the deliberate aliases', () => {
  const ALIASES = [['map', 'maps'], ['camera', 'video']];
  const key = (name) => icon(name).children.map((s) => s.attrs.d).join('|');
  const seen = new Map();
  for (const name of NAMES) {
    const k = key(name);
    const twin = seen.get(k);
    if (twin) assert.ok(ALIASES.some(([a, b]) => (a === twin && b === name) || (a === name && b === twin)), `${name} draws the same glyph as ${twin}`);
    else seen.set(k, name);
  }
});

test('Y1.5 unknown names fall back to the grid icon', () => {
  assert.deepEqual(icon('no-such-icon').children.map((s) => s.attrs.d), icon('grid').children.map((s) => s.attrs.d));
});
