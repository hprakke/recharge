// Profile editor extras: name gradient directions (P2), random look (P5), saved looks (P6), banner swatches (P7),
// role badges (P3) and the share link (P8). All DOM-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const {
  GRADIENT_DIRECTIONS, directionOf, angleOf, randomLook, parseLooks, addLook, removeLook, applyLook, loadLooks, storeLooks,
  LOOKS_KEY, MAX_LOOKS, LOOK_NAME_MAX, bannerSwatches,
} = await ui('profile/looks.js');
const { defaultExt, sanitize, sameProfile } = await ui('profile/schema.js');
const { parseFrame } = await ui('profile/frameParts.js');
const { profileBadges, profileLink } = await ui('profile/badges.js');
const { nameDesc } = await ui('profile/render.js');

function seq(values) { let i = 0; return () => values[i++ % values.length]; }
function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, map };
}

test('P2.1 directions map to angles and back (either way round)', () => {
  assert.deepEqual(GRADIENT_DIRECTIONS.map((d) => d.value), ['horizontal', 'diagonal', 'vertical']);
  for (const d of GRADIENT_DIRECTIONS) assert.equal(directionOf(angleOf(d.value)), d.value);
  assert.equal(directionOf(270), 'horizontal');
  assert.equal(directionOf(0), 'vertical');
  assert.equal(directionOf(360), 'vertical');
  assert.equal(directionOf(45), 'diagonal');
  assert.equal(directionOf(100), '');
  assert.equal(angleOf('sideways'), null);
});

test('P2.2 a direction renders as the name gradient angle; old profiles keep their angle', () => {
  const ext = defaultExt();
  ext.name.mode = 'gradient';
  ext.name.angle = angleOf('vertical');
  assert.match(nameDesc(sanitize(ext).name).vars['--pn-fill'], /^linear-gradient\(180deg, /);
  assert.equal(sanitize({ name: { mode: 'gradient', colors: ['#111111', '#222222'], angle: 100 } }).name.angle, 100);
});

test('P5.1 a random look is always valid: modular frame, right colour count, gradient name in a direction', () => {
  for (let s = 0; s < 60; s++) {
    let x = (s * 9301 + 49297) % 233280;
    const rng = () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
    const base = defaultExt();
    base.content.bio = 'keep me';
    const look = randomLook(base, rng);
    assert.ok(sameProfile(look, sanitize(look)), 'sanitize is a no-op');
    assert.ok(parseFrame(look.avatar.frame), look.avatar.frame);
    assert.ok(look.avatar.frameColors.length >= 1);
    assert.equal(look.name.mode, 'gradient');
    assert.ok(look.name.colors.length >= 2 && look.name.colors.length <= 3);
    assert.notEqual(directionOf(look.name.angle), '');
    assert.equal(look.content.bio, 'keep me');
  }
});

test('P5.2 the same random sequence gives the same look', () => {
  const r = [0.1, 0.5, 0.9, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6];
  assert.deepEqual(randomLook(defaultExt(), seq(r)), randomLook(defaultExt(), seq(r)));
});

test('P6.1 saving: named, newest first, same name replaces, capped', () => {
  const ext = defaultExt();
  ext.name.mode = 'solid'; ext.name.colors = ['#ff0000'];
  let list = addLook([], '  Red  ', ext, 1);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Red');
  assert.ok(list[0].code.startsWith('RP1.'));
  list = addLook(list, 'Blue', defaultExt(), 2);
  assert.deepEqual(list.map((l) => l.name), ['Blue', 'Red']);
  list = addLook(list, 'red', defaultExt(), 3);
  assert.deepEqual(list.map((l) => l.name), ['red', 'Blue']);
  assert.equal(addLook(list, '   ', ext), null);
  assert.equal(addLook(list, 'a‮b', ext), null);
  let many = [];
  for (let i = 0; i < MAX_LOOKS + 5; i++) many = addLook(many, 'L' + i, ext, i);
  assert.equal(many.length, MAX_LOOKS);
  assert.equal(many[0].name, 'L' + (MAX_LOOKS + 4));
  assert.equal(addLook([], 'x'.repeat(LOOK_NAME_MAX + 10), ext)[0].name.length, LOOK_NAME_MAX);
});

test('P6.2 loading a look restores its style but keeps your words; delete removes it', () => {
  const styled = defaultExt();
  styled.name.mode = 'gradient'; styled.name.colors = ['#112233', '#445566']; styled.name.angle = 180;
  styled.avatar.frame = 'm-zigzag-thick'; styled.avatar.frameColors = ['#abcdef', '#fedcba'];
  const list = addLook([], 'Zig', styled, 1);
  const current = defaultExt();
  current.content.bio = 'my bio';
  const applied = applyLook(list[0], current);
  assert.deepEqual(applied.name.colors, ['#112233', '#445566']);
  assert.equal(applied.avatar.frame, 'm-zigzag-thick');
  assert.equal(applied.content.bio, 'my bio');
  assert.deepEqual(removeLook(list, 'Zig'), []);
});

test('P6.3 storage round-trip; damaged or hostile stored data is skipped', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadLooks(storage), []);
  const list = addLook([], 'One', defaultExt(), 5);
  assert.equal(storeLooks(storage, list), true);
  assert.deepEqual(loadLooks(storage), list);
  storage.setItem(LOOKS_KEY, '{nope');
  assert.deepEqual(loadLooks(storage), []);
  storage.setItem(LOOKS_KEY, JSON.stringify([{ name: 'ok', code: 'RP1.abc', at: 1 }, { name: 'bad', code: 'javascript:1' }, { name: '', code: 'RP1.x' }, 7, { name: 'OK', code: 'RP1.dup' }]));
  assert.deepEqual(loadLooks(storage).map((l) => l.name), ['ok']);
  assert.equal(storeLooks(null, list), false);
  assert.equal(storeLooks({ getItem: () => null, setItem: () => { throw new Error('full'); } }, list), false);
  assert.deepEqual(parseLooks(null), []);
});

test('P7 banner swatches: valid colours, own colours first, no repeats', () => {
  const ext = defaultExt();
  ext.theme.accent = '#ff0000';
  const s = bannerSwatches(ext);
  assert.ok(s.length > 0 && s.length <= 12);
  assert.ok(s.every((c) => /^#[0-9a-f]{6}$/.test(c)));
  assert.equal(new Set(s).size, s.length);
  assert.equal(s[0], '#470000');
  assert.equal(bannerSwatches(defaultExt(), 4).length, 4);
});

test('P3 badges: admin or moderator, plus map maker with the map count', () => {
  const up = (kinds) => kinds.map((kind) => ({ kind }));
  assert.deepEqual(profileBadges({ admin: false, moderator: false, uploads: up(['skin']) }), []);
  assert.deepEqual(profileBadges({ admin: true, moderator: true, uploads: [] }).map((b) => b.id), ['admin']);
  const mod = profileBadges({ admin: false, moderator: true, uploads: up(['map', 'skin', 'map', 'map']) });
  assert.deepEqual(mod.map((b) => b.id), ['moderator', 'mapmaker']);
  assert.equal(mod[1].label, 'Map maker · 3 maps');
  assert.equal(profileBadges({ admin: false, moderator: false, uploads: up(['map']) })[0].label, 'Map maker · 1 map');
});

test('P8 share link is the player page address, name encoded', () => {
  assert.equal(profileLink('Flipped'), '#/community/players/Flipped');
  assert.equal(profileLink('a b/c'), '#/community/players/a%20b%2Fc');
});
