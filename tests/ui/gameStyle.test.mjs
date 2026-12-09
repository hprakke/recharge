import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { ringSamples, gameRing, gameLook, RING_SAMPLES } = await ui('account/gameStyle.js');
const { ringFor, FRAME_PICKER } = await ui('community/format.js');
const { identityPayload } = await ui('account/identity.js');

// Sample i covers the slice centred on (i + 0.5) * 5 degrees, clockwise from the top.
const at = (samples, deg) => samples[Math.floor((deg / 360) * RING_SAMPLES)];

test('7.10 a solid ring is one colour all round', () => {
  const s = ringSamples('#41f88d');
  assert.equal(s.length, RING_SAMPLES);
  assert.ok(s.every((c) => c === '#41F88DFF'));
});

test('7.11 a two-colour conic split puts each colour on its half', () => {
  const s = ringSamples('conic-gradient(#ff0000 0 180deg, #0000ff 180deg 360deg)');
  assert.equal(at(s, 10), '#FF0000FF');
  assert.equal(at(s, 170), '#FF0000FF');
  assert.equal(at(s, 190), '#0000FFFF');
  assert.equal(at(s, 350), '#0000FFFF');
});

test('7.12 repeating dashes alternate colour and transparent', () => {
  const s = ringSamples('repeating-conic-gradient(#41f88d 0 18deg, transparent 18deg 30deg)');
  assert.equal(at(s, 5), '#41F88DFF');
  assert.equal(at(s, 25).slice(7), '00');
  assert.equal(at(s, 35), '#41F88DFF'); // the pattern repeats every 30deg
});

test('7.13 an evenly spaced conic blends between stops', () => {
  const s = ringSamples('conic-gradient(#000000, #ffffff, #000000)');
  const mid = parseInt(at(s, 90).slice(1, 3), 16);
  assert.ok(mid > 90 && mid < 170, 'a quarter of the way round is grey, got ' + at(s, 90));
  assert.ok(parseInt(at(s, 180).slice(1, 3), 16) >= 0xf0, 'half way round is white, got ' + at(s, 180));
});

test('7.14 a linear ring runs from its first colour to its last across the ring', () => {
  const s = ringSamples('linear-gradient(90deg, #ff0000, #0000ff)'); // left red, right blue
  assert.equal(at(s, 270).slice(0, 3), '#FF'); // left side
  assert.equal(at(s, 90).slice(5, 7), 'FF'); // right side is blue
});

test('7.15 every frame in the picker converts, with spin and square kept', () => {
  for (const f of FRAME_PICKER) {
    const ring = ringFor(f.id, ['#ff4d4d', '#4d8dff']);
    if (!ring) continue;
    const g = gameRing(ring);
    assert.ok(g, 'frame ' + f.id + ' did not convert');
    assert.equal(g.colors.length, RING_SAMPLES);
    assert.ok(g.colors.every((c) => /^#[0-9A-F]{8}$/.test(c)), f.id);
    assert.equal(g.spin, ring.spin);
    assert.equal(g.square, ring.square);
  }
});

test('7.16 an unreadable background is dropped, not guessed', () => {
  assert.equal(ringSamples('url(x.png)'), null);
  assert.equal(ringSamples('conic-gradient(red, blue)'), null); // named colours never reach the ring tables
});

const style = (name, avatar) => ({
  name: { mode: 'default', colors: ['#41f88d', '#c63ed8'], angle: 90, effects: [], effectColor: null, font: 'vt323', weight: 'normal', spacing: 'normal', ...name },
  avatar: { shape: 'circle', frame: 'none', frameColors: [], ornament: 'none', ornamentColor: null, glow: 'none', zoom: 100, x: 50, y: 50, status: 'dot', ...avatar },
  accent: null,
});

test('7.17 the profile style gives the frame, shape and name effects', () => {
  const look = gameLook(null, style({ mode: 'gradient', colors: ['#ff0000', '#00ff00'], effects: ['shimmer', 'pulse', 'nope'], effectColor: '#123456' }, { frame: 's-spin-arc', frameColors: ['#ff0000'], shape: 'hex' }));
  assert.deepEqual(look.nameStops, ['#FF0000', '#00FF00']);
  assert.deepEqual(look.nameFx, ['shimmer', 'pulse']);
  assert.equal(look.fxColor, '#123456');
  assert.equal(look.shape, 'hex');
  assert.equal(look.ring.spin, true);
});

test('7.18 without a loaded style the account frame is used; no frame means no ring', () => {
  assert.ok(gameLook({ frame: 'gold', frame_colors: [] }, null).ring);
  assert.equal(gameLook({ frame: 'none' }, null).ring, null);
  assert.equal(gameLook(null, null).shape, 'circle');
});

test('7.19 the identity carries the ring and effects; the name style wins over name_color', () => {
  const me = { username: 'ada', name_color: '#00ff00', avatar_url: '/api/avatars/a.png' };
  const p = identityPayload(me, style({ mode: 'gradient', colors: ['#ff0000', '#0000ff'], effects: ['rainbow'] }, { frame: 'g-rainbow' }));
  assert.deepEqual(p.gradient, ['#FF0000', '#0000FF']);
  assert.equal(p.nameColor, '#FF0000');
  assert.equal(p.ring.length, RING_SAMPLES);
  assert.equal(p.ringSpin, false);
  assert.deepEqual(p.nameFx, ['rainbow']);
  assert.equal(p.shape, 'circle');
  // Without a style it is the old payload plus the default shape.
  const plain = identityPayload(me);
  assert.equal(plain.nameColor, '#00FF00');
  assert.equal('ring' in plain, false);
  assert.equal('nameFx' in plain, false);
});
