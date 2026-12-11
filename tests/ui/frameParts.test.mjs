import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allModularIds, bandStart, doubleMask, frameId, hubFrame, modularColorCount, parseFrame, partsOf, zigzagPoints } from '../../next/src/Recharge.App/ui/profile/frameParts.js';
import { ringFor } from '../../next/src/Recharge.App/ui/community/format.js';
import { frameColorCount, knownFrame } from '../../next/src/Recharge.App/ui/profile/schema.js';
import { hubFields } from '../../next/src/Recharge.App/ui/profile/hubmap.js';
import { defaultExt } from '../../next/src/Recharge.App/ui/profile/schema.js';

test('15.1 id round-trips through its parts', () => {
  for (const id of allModularIds()) assert.equal(frameId(parseFrame(id)), id);
  assert.equal(allModularIds().length, 11 * 3 * 2 * 2);
});

test('15.2 malformed ids are not frames', () => {
  for (const id of ['m-solid', 'm-laser-thin', 'm-solid-huge', 'm-solid-thin-spin-gap', 'x-solid-thin', 'm-solid-thin-gap-spin-x']) assert.equal(parseFrame(id), null, id);
});

test('15.3 every id fits the 32-char frame whitelist and survives knownFrame', () => {
  for (const id of allModularIds()) { assert.ok(id.length <= 32, id); assert.equal(knownFrame(id), id); }
});

test('15.4 ringFor draws the parts: spin, gap, thickness and colours', () => {
  const r = ringFor('m-dashed-thick-gap-spin', ['#112233']);
  assert.equal(r.spin, true); assert.equal(r.gap, true); assert.equal(r.weight, 0.18);
  assert.match(r.background, /#112233/);
  const g = ringFor('m-gradient-thin', ['#aa0000', '#00bb00']);
  assert.match(g.background, /^linear-gradient\(135deg, #aa0000, #00bb00\)$/);
});

test('15.5 colour counts follow the pattern', () => {
  assert.equal(modularColorCount('m-half-normal'), 2);
  assert.equal(frameColorCount('m-solid-thin'), 1);
  assert.equal(frameColorCount('s-half'), 2);
});

test('15.6 the hub gets a frame it knows', () => {
  assert.equal(hubFrame('m-solid-thick'), 's-thick');
  assert.equal(hubFrame('m-dashed-normal-spin'), 's-spin-dashed');
  assert.equal(hubFrame('s-ring'), 's-ring');
  const ext = defaultExt();
  ext.avatar.frame = 'm-comet-thin-spin';
  assert.equal(hubFields(ext).frame, 's-spin-comet');
});

test('15.7 old frames seed the builder with their nearest parts', () => {
  assert.deepEqual(partsOf('s-spin-dashed'), { pattern: 'dashed', weight: 'normal', gap: false, spin: true });
  assert.deepEqual(partsOf('g-rainbow'), { pattern: 'solid', weight: 'normal', gap: false, spin: false });
});

test('P1.1 zigzag and double frames: valid ids, colours, hub fallback', () => {
  for (const id of ['m-zigzag-thin', 'm-zigzag-thick-gap-spin', 'm-double-normal', 'm-double-thick-gap']) { assert.ok(parseFrame(id), id); assert.equal(knownFrame(id), id); }
  assert.equal(modularColorCount('m-zigzag-normal'), 2);
  assert.equal(modularColorCount('m-double-normal'), 1);
  assert.equal(hubFrame('m-double-normal'), 's-double');
  assert.equal(hubFrame('m-zigzag-normal-spin'), 's-spin-gradient');
});

test('P1.2 zigzag and double carry a numbers-only mask; other patterns none', () => {
  const z = ringFor('m-zigzag-normal', ['#aa0000', '#00bb00']);
  assert.match(z.mask, /^url\("data:image\/svg\+xml,[A-Za-z0-9%._'()*!~-]+"\)$/);
  assert.match(z.background, /^conic-gradient\(#aa0000, #00bb00, #aa0000\)$/);
  const d = ringFor('m-double-thick-gap', ['#123456']);
  assert.equal(d.background, '#123456');
  assert.match(d.mask, /^radial-gradient\(circle closest-side, transparent [\d.]+%, #000 [\d.]+% [\d.]+%, transparent [\d.]+% [\d.]+%, #000 [\d.]+%\)$/);
  assert.equal(ringFor('m-solid-thin', ['#123456']).mask, undefined);
  assert.equal(ringFor('s-ring', ['#123456']).mask, undefined);
});

test('P1.3 the zigzag stays inside the visible band', () => {
  for (const [w, gap] of [[0.06, false], [0.14, false], [0.13, true]]) {
    const inner = 50 * bandStart(w, gap);
    for (const [x, y] of zigzagPoints(w, gap)) {
      const r = Math.hypot(x - 50, y - 50);
      assert.ok(r <= 50.01 && r >= inner - 0.01, w + ' ' + r);
    }
  }
  assert.ok(bandStart(0.1, true) > bandStart(0.1, false));
  assert.match(doubleMask(0.09, false), /transparent 82%/);
});
