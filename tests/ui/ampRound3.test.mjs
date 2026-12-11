// Amplifier round 3 (G1-G10): the DOM-free logic of layer opacity, the cross-map clipboard, map checks for gates,
// stamps, mirroring a map, go-to / cell readout, the best-run ghost, the course outline, colour-blind safe colours and
// the tile-set swap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { AmpMap } = await ui('amp/core/map.js');
const lv = await ui('amp/core/layerview.js');
const clipboard = await ui('amp/clipboard.js');
const { validateMap, gateIssues, reachableFrom } = await ui('amp/stats.js');
const stamps = await ui('amp/core/stamps.js');
const { stampEdits, stampFootprint } = await ui('amp/tools/stamp.js');
const { mirrorMap, mapSpanX } = await ui('amp/core/mirror.js');
const { toMapJson, fromMapJson } = await ui('amp/model.js');
const { parseGoto, cellReadout } = await ui('amp/core/goto.js');
const gh = await ui('amp/sim/ghost.js');
const { Playtest } = await ui('amp/sim/playtest.js');
const { courseOutline, outlineText } = await ui('amp/core/outline.js');
const palette = await ui('amp/core/palette.js');
const { courseColor, COURSE_COLORS } = await ui('amp/content/coursedata.js');
const { tileSetCounts, replaceTileSetEdits } = await ui('amp/core/tilereplace.js');
const { TOOLS } = await ui('amp/tools/index.js');
const { shortcutSheet } = await ui('amp/shortcuts.js');

function memStore(limit = Infinity) {
  const m = new Map();
  const used = () => [...m.values()].reduce((n, v) => n + v.length, 0);
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { const s = String(v); if (used() - (m.get(k)?.length ?? 0) + s.length > limit) throw new Error('QuotaExceeded'); m.set(k, s); },
    removeItem: (k) => m.delete(k),
    m,
  };
}

// ---- G1 layer opacity ----

test('G1.1 opacity clamps to 0.1..1, defaults to 1 and drops full entries', () => {
  assert.equal(lv.clampOpacity(0), 0.1);
  assert.equal(lv.clampOpacity(2), 1);
  assert.equal(lv.clampOpacity('0.456'), 0.46);
  assert.equal(lv.clampOpacity(NaN), 1);
  assert.equal(lv.opacityOf({}, 'main'), 1);
  let t = lv.withOpacity({}, 'back', 0.3);
  assert.deepEqual(t, { back: 0.3 });
  assert.equal(lv.anyFaded(t), true);
  t = lv.withOpacity(t, 'back', 1);
  assert.deepEqual(t, {});
  assert.equal(lv.anyFaded(t), false);
  assert.equal(lv.opacityText(0.5), '50%');
});

test('G1.2 layer opacity is a view aid: the saved map file never carries it', () => {
  const map = new AmpMap('x');
  map.set('blocks', '0,0', 'plate');
  const json = JSON.stringify(toMapJson(map));
  assert.ok(!/opacity/i.test(json));
  assert.deepEqual(Object.keys(map.layerDefs[0]).sort(), ['id', 'locked', 'name', 'role', 'visible']);
});

// ---- G2 copy / paste between maps ----

test('G2.1 a clip copied in one map pastes into another after a round trip through storage', () => {
  const a = new AmpMap('a');
  a.layerDefs.push({ id: 'front2', name: 'Extra', role: 'front', visible: true, locked: false });
  a.set('blocks', '4,4', 'plate'); a.set('spikes', '5,4', 'spike:0'); a.set('deco@front2', '4,5', { s: 'x' });
  const clip = clipboard.copySelection(a, [{ layer: 'blocks', key: '4,4' }, { layer: 'spikes', key: '5,4' }, { layer: 'deco@front2', key: '4,5' }]);
  const back = clipboard.parseClip(clipboard.serializeClip(clip));
  assert.deepEqual(back, clip);
  const b = new AmpMap('b'); // no "front2" layer here: that thing goes to the main deco layer
  const edits = clipboard.pasteEdits(back, 10, 0, b);
  assert.deepEqual(edits.map((e) => e.layer + ' ' + e.key).sort(), ['blocks 10,0', 'deco 10,1', 'spikes 11,0']);
});

// ---- G3 validation: gates ----

test('G3.1 gates on one cell and gates buried in ground are reported with a place to jump to', () => {
  const map = new AmpMap('v');
  map.set('course', 'spawn', { x: 0, y: 0 });
  map.set('course', 'start', { x: 0, y: 0 });
  map.set('course', 'end', { x: 6, y: 0 });
  map.set('blocks', '6,0', 'plate'); map.set('blocks', '6,1', 'plate');
  const issues = gateIssues(map);
  const overlap = issues.find((i) => i.code === 'gate-overlap');
  assert.ok(overlap && /Spawn and Course 1 start gate/.test(overlap.text));
  assert.deepEqual(overlap.at, { x: 0, y: 0 });
  const buried = issues.find((i) => i.code === 'gate-buried');
  assert.ok(buried && /end gate/.test(buried.text));
  assert.deepEqual(buried.at, { x: 6, y: 0 });
  assert.ok(validateMap(map).some((i) => i.code === 'gate-overlap'), 'validateMap includes the gate checks');
});

test('G3.2 an end gate walled off from the spawn is unreachable; an open one is fine', () => {
  const map = new AmpMap('r');
  map.set('course', 'spawn', { x: 0, y: 0 });
  map.set('course', 'start', { x: 1, y: 0 });
  map.set('course', 'end', { x: 20, y: 0 });
  assert.ok(!gateIssues(map).some((i) => i.code === 'end-unreachable'));
  // a closed box of ground around the end gate
  for (let x = 18; x <= 22; x++) { map.set('blocks', x + ',-2', 'plate'); map.set('blocks', x + ',3', 'plate'); }
  for (let y = -2; y <= 3; y++) { map.set('blocks', '18,' + y, 'plate'); map.set('blocks', '22,' + y, 'plate'); }
  const un = gateIssues(map).find((i) => i.code === 'end-unreachable');
  assert.ok(un, 'walled-off end reported');
  assert.deepEqual(un.at, { x: 20, y: 0 });
  // a gap in the wall opens it again
  map.set('blocks', '18,0', undefined);
  assert.ok(!gateIssues(map).some((i) => i.code === 'end-unreachable'));
  assert.ok(reachableFrom(map, { x: 0, y: 0 }).has('20,0'));
});

test('G3.3 walk-through tiles do not wall anything off', () => {
  const map = new AmpMap('w');
  map.set('course', 'spawn', { x: 0, y: 0 });
  map.set('course', 'end', { x: 4, y: 0 });
  for (let y = -3; y <= 3; y++) map.set('blocks@back', '2,' + y, 'plate'); // a background layer: walk-through
  assert.ok(!gateIssues(map).some((i) => i.code === 'end-unreachable'));
});

// ---- G4 stamps ----

test('G4.1 stamps save, rename, delete and survive storage; junk is ignored', () => {
  const s = memStore();
  const map = new AmpMap('s');
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '1,0', 'plate');
  const clip = clipboard.copySelection(map, [{ layer: 'blocks', key: '0,0' }, { layer: 'blocks', key: '1,0' }]);
  let list = stamps.addStamp([], clip, '  My   ledge ', 1000);
  assert.equal(list[0].name, 'My ledge');
  assert.equal(stamps.stampSize(list[0]), '2 x 1 cells, 2 things');
  list = stamps.addStamp(list, clip, '', 1000);
  assert.equal(list[0].name, 'Stamp');
  assert.notEqual(list[0].id, list[1].id);
  assert.ok(stamps.writeStamps(s, list));
  assert.deepEqual(stamps.readStamps(s), list);
  list = stamps.renameStamp(list, list[1].id, 'Ledge');
  assert.equal(list[1].name, 'Ledge');
  list = stamps.removeStamp(list, list[0].id);
  assert.equal(list.length, 1);
  s.setItem(stamps.STAMPS_KEY, JSON.stringify([{ id: 'x', name: 'bad', clip: { v: 9 } }, null, ...list]));
  assert.deepEqual(stamps.readStamps(s).map((x) => x.name), ['Ledge']);
  s.setItem(stamps.STAMPS_KEY, 'not json');
  assert.deepEqual(stamps.readStamps(s), []);
  assert.equal(stamps.writeStamps(memStore(10), list), false, 'a full store refuses without throwing');
  let many = [];
  for (let i = 0; i < stamps.STAMPS_MAX + 5; i++) many = stamps.addStamp(many, clip, 'n' + i, i);
  assert.equal(many.length, stamps.STAMPS_MAX);
});

test('G4.2 placing a stamp: bottom-left at the cell, skipping locked and hidden layers', () => {
  const map = new AmpMap('p');
  const clip = { v: 1, w: 2, h: 2, items: [{ l: 'blocks', dx: 0, dy: 0, v: 'plate' }, { l: 'deco@front', dx: 1, dy: 1, v: { s: 'x' } }, { l: 'blocks@back', dx: 1, dy: 0, v: 'plate' }] };
  assert.deepEqual(stampEdits(clip, { x: 5, y: 5 }, map).map((e) => e.layer + ' ' + e.key), ['blocks 5,5', 'deco@front 6,6', 'blocks@back 6,5']);
  map.layerDefs.find((l) => l.id === 'front').visible = false;
  map.layerDefs.find((l) => l.id === 'back').locked = true;
  assert.deepEqual(stampEdits(clip, { x: 5, y: 5 }, map).map((e) => e.layer + ' ' + e.key), ['blocks 5,5']);
  assert.deepEqual(stampFootprint(clip, { x: 0, y: 0 }), [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }]);
});

test('G4.3 the Stamp tool has its own free hotkey and is on the shortcut sheet', () => {
  const keys = TOOLS.map((t) => t.hotkey);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(TOOLS.some((t) => t.id === 'stamp' && t.hotkey === 'W'));
  assert.ok(shortcutSheet()[0].items.some((i) => i.keys === 'W' && i.what === 'Stamp'));
});

// ---- G5 mirror ----

test('G5.1 mirroring flips places about the middle and flips what can flip; the source is untouched', () => {
  const map = new AmpMap('Level');
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '10,0', 'plate');
  map.set('spikes', '2,1', 'spike:1');
  map.set('deco', '3,2', { s: 'x' });
  map.set('course', 'spawn', { x: 1, y: 1 });
  map.set('course', 'start', { x: 2, y: 1 });
  map.set('course', 'end', { x: 9, y: 1 });
  map.set('course', 'meta', { reward: { currency: 'Cash', amount: 5 } });
  const before = JSON.stringify(toMapJson(map));
  const { map: m, kept } = mirrorMap(map);
  assert.equal(JSON.stringify(toMapJson(map)), before, 'source unchanged');
  assert.equal(m.name, 'Level (mirrored)');
  assert.equal(kept, 0);
  assert.deepEqual(mapSpanX(m), mapSpanX(map), 'stays over the same span');
  assert.equal(m.get('blocks', '10,0'), 'plate');
  assert.equal(m.get('blocks', '0,0'), 'plate');
  assert.equal(m.get('spikes', '8,1'), 'spike:3', 'a right-pointing spike points left');
  assert.deepEqual(m.get('deco', '7,2'), { s: 'x', fx: true });
  assert.deepEqual(m.get('course', 'spawn'), { x: 9, y: 1 });
  assert.deepEqual(m.get('course', 'start'), { x: 8, y: 1 });
  assert.deepEqual(m.get('course', 'end'), { x: 1, y: 1 });
  assert.deepEqual(m.get('course', 'meta'), { reward: { currency: 'Cash', amount: 5 } });
  // twice is the original
  assert.equal(JSON.stringify(toMapJson(mirrorMap(m, 'Level').map)), before);
});

test('G5.2 movers, arrows and object triggers mirror their shapes; foreign objects are counted', () => {
  const map = new AmpMap('m');
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '20,0', 'plate');
  map.set('movers', '4,4', { dx: 6, dy: 2, w: 2, h: 1, path: [[0, 0], [3, 0], [6, 2]] });
  map.set('arrows', '2,2', { cells: [[0, 0], [1, 0], [1, 1]] });
  map.set('objects', '5,0', { t: 'spring', trig: { dx: 12, w: 10 } });
  map.raw = { groups: [{ objects: [{ amp: true }, { name: 'foreign' }] }] };
  const { map: m, kept } = mirrorMap(map);
  assert.equal(kept, 1);
  const mv = m.get('movers', '16,4');
  assert.equal(mv.dx, -6);
  assert.deepEqual(mv.path, [[0, 0], [-3, 0], [-6, 2]]);
  assert.deepEqual(mv.tiles, [[1, 0], [0, 0]], 'an even-width platform (tiles -1..0) spells out its mirrored tiles (1..0)');
  assert.deepEqual(m.get('arrows', '18,2').cells, [[0, 0], [-1, 0], [-1, 1]]);
  assert.equal(m.get('objects', '15,0').trig.dx, -12);
  // the mirrored map writes a file the loader reads back
  const back = fromMapJson(JSON.parse(JSON.stringify(toMapJson(m))));
  assert.equal(back.get('movers', '16,4').dx, -6);
});

// ---- G6 go to / readout ----

test('G6.1 the cell readout gives the cell and its level position', () => {
  assert.equal(cellReadout({ x: 3, y: -2 }), 'cell 3, -2 · x 96 y -64');
  assert.equal(cellReadout(null), '');
});

test('G6.2 go-to reads cells and level units, and refuses anything else', () => {
  assert.deepEqual(parseGoto('12, -3'), { x: 12, y: -3 });
  assert.deepEqual(parseGoto(' 12 -3 '), { x: 12, y: -3 });
  assert.deepEqual(parseGoto('x=4 y=5'), { x: 4, y: 5 });
  assert.deepEqual(parseGoto('(7;8)'), { x: 7, y: 8 });
  assert.deepEqual(parseGoto('384u, -96u'), { x: 12, y: -3 });
  assert.deepEqual(parseGoto('100px 31px'), { x: 3, y: 0 });
  for (const bad of ['', '12', '1, 2, 3', 'abc', '1.5, 2', 'go 1 2']) assert.equal(parseGoto(bad), null, bad);
});

// ---- G7 ghost ----

test('G7.1 the quicker finish of a course becomes the ghost; it is read frame by frame', () => {
  const run = [];
  gh.recordFrame(run, 1, 2); gh.recordFrame(run, 3.04, 4);
  assert.deepEqual(run, [1, 2, 3, 4]);
  let g = gh.betterGhost(null, 'c1', 2, run);
  assert.deepEqual(g, { course: 'c1', frames: 2, pts: [1, 2, 3, 4] });
  assert.equal(gh.betterGhost(g, 'c1', 5, [9, 9]), g, 'a slower run keeps the old ghost');
  assert.equal(gh.betterGhost(g, 'c1', 1, [7, 7]).frames, 1);
  assert.equal(gh.betterGhost(g, 'c2', 9, [7, 7]).course, 'c2', 'another course replaces it');
  assert.equal(gh.betterGhost(g, '', 1, [7, 7]), g);
  assert.deepEqual(gh.ghostAt(g, 1), { x: 1, y: 2 });
  assert.deepEqual(gh.ghostAt(g, 2), { x: 3, y: 4 });
  assert.deepEqual(gh.ghostAt(g, 99), { x: 3, y: 4 }, 'waits at its finish');
  assert.equal(gh.ghostAt(null, 1), null);
});

test('G7.2 ghosts are kept by map folder; new maps and junk are not', () => {
  const s = memStore();
  const g = { course: 'c1', frames: 2, pts: [1, 2, 3, 4] };
  gh.writeGhost(s, 'Folder', g);
  assert.deepEqual(gh.readGhost(s, 'Folder'), g);
  assert.equal(gh.readGhost(s, null), null);
  gh.writeGhost(s, null, g);
  assert.equal(s.m.size, 1);
  s.setItem(gh.GHOST_PREFIX + 'bad', '{"course":"c1","frames":2,"pts":[1,2,3]}');
  assert.equal(gh.readGhost(s, 'bad'), null);
  gh.writeGhost(s, 'Folder', null);
  assert.equal(gh.readGhost(s, 'Folder'), null);
  assert.equal(gh.mapIdOfHash('#/amp/My%20Map?join=X'), 'My Map');
  assert.equal(gh.mapIdOfHash('#/amp/new'), null);
  assert.equal(gh.mapIdOfHash('#/amp/demo'), null);
  assert.equal(gh.mapIdOfHash('#/library'), null);
});

test('G7.3 a playtest run records one point per frame and starts over on reset', () => {
  const map = new AmpMap('p');
  for (let x = -5; x < 30; x++) map.set('blocks', x + ',-1', 'plate');
  map.set('course', 'spawn', { x: 0, y: 0 });
  const cam = { zoom: 1, x: 0, y: 0, width: 100, height: 100 };
  const p = new Playtest(map, cam, () => {}, () => {});
  for (let i = 0; i < 10; i++) p.tick(2);
  assert.equal(p.run.length, 20);
  assert.ok(Math.abs(gh.ghostAt({ course: 'c', frames: 10, pts: p.run }, p.state.f).x - p.state.x) <= 0.05, 'the last point is where the player is');
  p.reset(false);
  assert.equal(p.run.length, 0);
});

// ---- G8 course outline ----

test('G8.1 the outline lists courses with gates, resets, reward and a frame', () => {
  const map = new AmpMap('o');
  map.set('course', 'start', { x: 0, y: 0 });
  map.set('course', 'end', { x: 10, y: 3 });
  map.set('course', 'reset:1', { x: 5, y: 1 });
  map.set('course', 'meta', { reward: { currency: 'GreenPower', amount: 3 } });
  map.set('course', 'c2:start', { x: 40, y: 0 });
  const rows = courseOutline(map);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'Course 1');
  assert.deepEqual(rows[0].frame, { x0: -2, y0: -1, x1: 12, y1: 8 });
  assert.equal(outlineText(rows[0]), 'start 0, 0 → end 10, 3 · 1 reset · 3 GreenPower');
  assert.equal(rows[0].problem, '');
  assert.equal(rows[1].problem, 'no end gate');
  assert.equal(outlineText(rows[1]), 'start 40, 0 → end - · 0 cash');
  assert.deepEqual(courseOutline(new AmpMap('e')), []);
});

// ---- G9 colour-blind safe colours ----

test('G9.1 the safe palette swaps course, gate and trigger colours and switches back', () => {
  const map = new AmpMap('c');
  map.set('course', 'start', { x: 0, y: 0 });
  map.set('course', 'c2:start', { x: 9, y: 0 });
  try {
    assert.equal(courseColor(map, 'c1'), COURSE_COLORS[0]);
    assert.equal(palette.setSafeColors(true), true);
    assert.equal(palette.setSafeColors(true), false, 'no change, no redraw');
    assert.equal(courseColor(map, 'c1'), palette.SAFE_COURSE_COLORS[0]);
    assert.equal(courseColor(map, 'c2'), palette.SAFE_COURSE_COLORS[1]);
    assert.equal(palette.gateColor('spawn'), palette.SAFE.sky);
    assert.equal(palette.triggerColor('kill', '#ff4f6d'), palette.SAFE.vermillion);
    assert.equal(palette.triggerColor('unknown', '#123456'), palette.SAFE.white);
    // every safe colour is one of Okabe & Ito's
    const okabe = new Set(Object.values(palette.SAFE));
    for (const c of [...palette.SAFE_COURSE_COLORS, ...Object.values(palette.SAFE_TRIGGERS)]) assert.ok(okabe.has(c), c);
  } finally {
    palette.setSafeColors(false);
  }
  assert.equal(palette.triggerColor('kill', '#ff4f6d'), '#ff4f6d');
  assert.equal(palette.gateColor('spawn'), '#5ec8f0');
});

// ---- G10 tile-set swap ----

test('G10.1 the swap counts tiles per set and replaces one set with another, leaving locked layers', () => {
  const map = new AmpMap('t');
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '1,0', 'plate'); map.set('blocks', '2,0', 'grate');
  map.set('blocks@back', '0,1', 'plate');
  map.set('spikes', '3,0', 'plate'); // another content: never touched
  assert.deepEqual(tileSetCounts(map).map((s) => s.id + ':' + s.count), ['plate:3', 'grate:1']);
  let edits = replaceTileSetEdits(map, 'plate', 'darkplate');
  assert.equal(edits.length, 3);
  assert.ok(edits.every((e) => e.value === 'darkplate'));
  assert.ok(!edits.some((e) => e.layer === 'spikes'));
  map.layerDefs.find((l) => l.id === 'back').locked = true;
  edits = replaceTileSetEdits(map, 'plate', 'darkplate');
  assert.equal(edits.length, 2);
  assert.deepEqual(tileSetCounts(map).map((s) => s.id + ':' + s.count), ['plate:2', 'grate:1']);
  assert.deepEqual(replaceTileSetEdits(map, 'plate', 'plate'), []);
  assert.deepEqual(replaceTileSetEdits(map, 'plate', 'not-a-set'), []);
});
