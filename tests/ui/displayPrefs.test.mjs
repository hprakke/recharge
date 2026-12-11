// Overnight G1/G2/G9/G10/G11: display preferences (accent, scale, contrast, font, start page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDisplay, DEFAULT_DISPLAY, parseDisplay, saveDisplay, startHash } from '../../next/src/Recharge.App/ui/settings/display.js';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const fakeRoot = () => { const style = new Map(); return { dataset: {}, style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k), get: (k) => style.get(k) } }; };

test('G.1 bad or missing prefs fall back to defaults', () => {
  assert.deepEqual(parseDisplay(null), DEFAULT_DISPLAY);
  assert.deepEqual(parseDisplay('not json'), DEFAULT_DISPLAY);
  assert.deepEqual(parseDisplay('{"accent":"plaid","scale":333,"font":"comic","start":"moon","contrast":"yes"}'), DEFAULT_DISPLAY);
});

test('G.2 known values are kept', () => {
  assert.deepEqual(parseDisplay('{"accent":"blue","scale":125,"font":"system","start":"library","contrast":true}'),
    { accent: 'blue', scale: 125, font: 'system', start: 'library', contrast: true, compactNav: false });
});

test('G.3 apply writes data attributes and zoom; defaults clear them', () => {
  const root = fakeRoot();
  applyDisplay({ accent: 'orange', scale: 110, contrast: true, font: 'system', start: 'home' }, root);
  assert.equal(root.dataset.accent, 'orange');
  assert.equal(root.dataset.contrast, 'high');
  assert.equal(root.dataset.font, 'system');
  assert.equal(root.style.get('zoom'), '1.1');
  applyDisplay(DEFAULT_DISPLAY, root);
  assert.equal(root.dataset.accent, undefined);
  assert.equal(root.dataset.contrast, undefined);
  assert.equal(root.dataset.font, undefined);
  assert.equal(root.style.get('zoom'), undefined);
});

test('G.4 save merges with what is stored', () => {
  const store = memory();
  saveDisplay({ accent: 'blue' }, store);
  const next = saveDisplay({ scale: 90 }, store);
  assert.equal(next.accent, 'blue');
  assert.equal(next.scale, 90);
});

test('G.5 start page: fixed pages, and "last" never reopens the editor or a panel', () => {
  const store = memory();
  assert.equal(startHash({ ...DEFAULT_DISPLAY, start: 'library' }, store), '#/library');
  assert.equal(startHash({ ...DEFAULT_DISPLAY, start: 'last' }, store), '#/home');
  store.setItem('recharge.lastRoute', '#/community/forum');
  assert.equal(startHash({ ...DEFAULT_DISPLAY, start: 'last' }, store), '#/community/forum');
  store.setItem('recharge.lastRoute', '#/amp/my-map');
  assert.equal(startHash({ ...DEFAULT_DISPLAY, start: 'last' }, store), '#/home');
  store.setItem('recharge.lastRoute', '#/library/item/maps/x');
  assert.equal(startHash({ ...DEFAULT_DISPLAY, start: 'last' }, store), '#/home');
});
