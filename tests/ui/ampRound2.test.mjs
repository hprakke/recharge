// Amplifier round 2 (B1-B10): the DOM-free logic of measure, snap, turn / mirror, note pins, brush ghost, map info,
// best times, death heatmap, local version history and select-all-of-a-kind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { AmpMap } = await ui('amp/core/map.js');
const { measure, measureText } = await ui('amp/tools/measure.js');
const snap = await ui('amp/core/snap.js');
const { resizeZone } = await ui('amp/tools/select.js');
const tf = await ui('amp/core/transform.js');
const { contentById } = await ui('amp/content/index.js');
const { turnTrigger, flipTrigger } = await ui('amp/content/triggers.js');
const notes = await ui('amp/core/notes.js');
const { toMapJson, fromMapJson } = await ui('amp/model.js');
const { ghostPlan } = await ui('amp/tools/ghost.js');
const info = await ui('amp/core/mapinfo.js');
const best = await ui('amp/sim/besttimes.js');
const heat = await ui('amp/sim/heatmap.js');
const ver = await ui('amp/core/versions.js');
const sk = await ui('amp/core/selectKind.js');
const prefs = await ui('amp/core/prefs.js');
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

// ---- B1 measure ----

test('B1.1 measure gives dx, dy, length and the cells spanned', () => {
  assert.deepEqual(measure({ x: 0, y: 0 }, { x: 3, y: 4 }), { dx: 3, dy: 4, length: 5, w: 4, h: 5 });
  assert.deepEqual(measure({ x: 2, y: 2 }, { x: -1, y: 2 }), { dx: -3, dy: 0, length: 3, w: 4, h: 1 });
  assert.equal(measure({ x: 5, y: 5 }, { x: 5, y: 5 }).length, 0);
  assert.equal(measureText(measure({ x: 0, y: 0 }, { x: 1, y: 1 })), 'dx 1  dy 1  len 1.41 tiles (2 x 2 cells)');
  assert.equal(measureText(measure({ x: 0, y: 0 }, { x: 1, y: 0 })), 'dx 1  dy 0  len 1 tile (2 x 1 cells)');
});

test('B1.2 the Measure and Note tools are registered with free hotkeys and listed on the shortcut sheet', () => {
  const keys = TOOLS.map((t) => t.hotkey);
  assert.equal(new Set(keys).size, keys.length, 'no two tools share a hotkey');
  assert.ok(TOOLS.some((t) => t.id === 'measure' && t.hotkey === 'Q'));
  assert.ok(TOOLS.some((t) => t.id === 'note' && t.hotkey === 'N'));
  const all = shortcutSheet().flatMap((g) => g.items.map((i) => i.keys));
  for (const k of ['Q', 'N', 'H / Shift+H', 'Ctrl+Shift+A', 'Shift+S']) assert.ok(all.includes(k), k);
});

// ---- B2 snap ----

test('B2.1 snap step: the setting, flipped by Shift', () => {
  assert.equal(snap.snapStep(16, false), 16);
  assert.equal(snap.snapStep(16, true), 0);
  assert.equal(snap.snapStep(0, false), 0);
  assert.equal(snap.snapStep(0, true), 16);
  assert.equal(snap.snapStep(99, false), 16, 'an unknown setting falls back to the default');
  assert.equal(snap.snapTo(23, 16), 16);
  assert.equal(snap.snapTo(25, 16), 32);
  assert.equal(snap.snapTo(23.6, 0), 24);
  assert.equal(snap.snapTo(-9, 8), -8);
  assert.deepEqual([0, 8, 16, 32].map(snap.nextSnap), [8, 16, 32, 0]);
});

test('B2.2 a zone resize follows the snap step and never goes under 16', () => {
  const t = { w: 256, h: 256 }, handle = { sx: 1, sy: 0 };
  assert.deepEqual(resizeZone(t, handle, 0, 0, 101, 0, 32), { w: 192, h: 256 });
  assert.deepEqual(resizeZone(t, handle, 0, 0, 101, 0, 0), { w: 202, h: 256 });
  assert.deepEqual(resizeZone(t, handle, 0, 0, 101, 0, false), { w: 208, h: 256 }, 'the old default (16) still holds');
  assert.deepEqual(resizeZone(t, handle, 0, 0, 101, 0, true), { w: 202, h: 256 }, 'the old fine mode still holds');
  assert.deepEqual(resizeZone(t, handle, 0, 0, 1, 0, 32), { w: 16, h: 256 });
});

test('B2.3 view prefs keep snap, ghost and note pins', () => {
  const s = memStore();
  prefs.writePrefs(s, { ...prefs.DEFAULT_PREFS(), snap: 32, ghost: false, notes: false });
  const p = prefs.readPrefs(s);
  assert.equal(p.snap, 32); assert.equal(p.ghost, false); assert.equal(p.notes, false);
  s.setItem(prefs.PREFS_KEY, '{"snap":7}');
  assert.equal(prefs.readPrefs(s).snap, 16);
});

// ---- B3 turn / mirror ----

test('B3.1 offsets turn and mirror inside the box', () => {
  // a 3 wide, 2 high box
  assert.deepEqual(tf.transformOffset(0, 0, 3, 2, 'flipX'), [2, 0]);
  assert.deepEqual(tf.transformOffset(2, 1, 3, 2, 'flipY'), [2, 0]);
  assert.deepEqual(tf.transformOffset(2, 0, 3, 2, 'ccw'), [1, 2]);
  assert.deepEqual(tf.transformOffset(2, 0, 3, 2, 'cw'), [0, 0]);
  // four quarter turns come back
  let p = [2, 1], w = 3, h = 2;
  for (let i = 0; i < 4; i++) { p = tf.transformOffset(p[0], p[1], w, h, 'ccw'); [w, h] = [h, w]; }
  assert.deepEqual(p, [2, 1]);
  assert.deepEqual(tf.turnVector(512, 0, 1), [0, 512]);
  assert.deepEqual(tf.turnVector(512, 0, -1), [0, -512]);
});

test('B3.2 a selection turns as a whole: places move, spikes turn, one-way blocks stay blocks', () => {
  const map = new AmpMap();
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '1,0', 'plate'); map.set('blocks', '2,0', 'plate');
  map.set('spikes', '2,1', 'spike:0');
  const sel = [{ layer: 'blocks', key: '0,0' }, { layer: 'blocks', key: '1,0' }, { layer: 'blocks', key: '2,0' }, { layer: 'spikes', key: '2,1' }];
  const r = tf.transformSelection(map, sel, 'ccw');
  assert.equal(r.blocked, undefined);
  for (const e of r.edits) map.set(e.layer, e.key, e.value);
  // 3x2 turns to 2x3, kept about the middle: origin (0 + floor((3-2)/2), 0 + floor((2-3)/2)) = (0, -1)
  assert.deepEqual([...map.layers.blocks.keys()].sort(), ['1,-1', '1,0', '1,1']);
  assert.deepEqual([...map.layers.spikes.entries()], [['0,1', 'spike:1']]);
  assert.equal(r.members.length, 4);
});

test('B3.3 mirroring flips values that can flip and refuses fixed things, locks and blockers', () => {
  const map = new AmpMap();
  map.set('spikes', '0,0', 'spike:1'); map.set('deco', '1,0', { s: 'x', fx: true });
  const r = tf.transformSelection(map, [{ layer: 'spikes', key: '0,0' }, { layer: 'deco', key: '1,0' }], 'flipX');
  for (const e of r.edits) map.set(e.layer, e.key, e.value);
  assert.equal(map.get('spikes', '1,0'), 'spike:3');
  assert.deepEqual(map.get('deco', '0,0'), { s: 'x' });
  // a mover is several cells: refused whole
  map.set('movers', '5,5', { tiles: [] });
  assert.match(tf.transformSelection(map, [{ layer: 'spikes', key: '1,0' }, { layer: 'movers', key: '5,5' }], 'cw').blocked, /cannot/);
  map.set('blocks', '0,5', 'plate');
  map.layerDefs.find((l) => l.id === 'main').locked = true;
  assert.match(tf.transformSelection(map, [{ layer: 'blocks', key: '0,5' }], 'flipX').blocked, /locked/);
  assert.equal(tf.transformSelection(map, [], 'flipX').blocked, 'Select something first.');
});

test('B3.4 a blocked turn names what is in the way', () => {
  const map = new AmpMap();
  map.set('blocks', '0,0', 'plate'); map.set('blocks', '1,0', 'plate');
  map.set('blocks', '0,-1', 'dirt'); // not selected, and where (0,0) turns to
  const r = tf.transformSelection(map, [{ layer: 'blocks', key: '0,0' }, { layer: 'blocks', key: '1,0' }], 'ccw');
  assert.match(r.blocked, /in the way/);
  assert.equal(r.edits.length, 0);
});

test('B3.5 trigger zones turn their size and directions, and mirror their directions', () => {
  assert.deepEqual(turnTrigger({ kind: 'teleport', w: 256, h: 64, tx: 512, ty: 0 }, 1), { kind: 'teleport', w: 64, h: 256, tx: 0, ty: 512 });
  assert.deepEqual(turnTrigger({ kind: 'move', w: 100, h: 100, dx: 0, dy: 256 }, -1), { kind: 'move', w: 100, h: 100, dx: 256, dy: 0 });
  assert.deepEqual(flipTrigger({ kind: 'teleport', w: 256, h: 256, tx: 512, ty: 32 }, 'x'), { kind: 'teleport', w: 256, h: 256, tx: -512, ty: 32 });
  assert.deepEqual(flipTrigger({ kind: 'background', w: 256, h: 256 }, 'y'), { kind: 'background', w: 256, h: 256 });
  const spikes = contentById('spikes');
  assert.equal(spikes.flip('spike:0', 'y'), 'spike:2');
  assert.equal(spikes.flip('spike:a', 'x'), 'spike:a', 'auto stays auto');
  const deco = contentById('deco');
  assert.deepEqual(deco.flip({ s: 'x' }, 'y'), { s: 'x', fy: true });
});

// ---- B4 notes ----

test('B4.1 notes add, edit, remove, find and clean', () => {
  let list = notes.addNote([], { x: 1, y: 2 }, '  tighten this jump  ', '#41f88d', 1000);
  assert.equal(list.length, 1);
  assert.deepEqual({ ...list[0], id: 'x' }, { id: 'x', x: 1, y: 2, text: 'tighten this jump', color: '#41f88d' });
  assert.equal(notes.addNote(list, { x: 0, y: 0 }, '   ').length, 1, 'an empty note is not added');
  list = notes.addNote(list, { x: 1, y: 2 }, 'second', undefined, 1000);
  assert.notEqual(list[0].id, list[1].id);
  assert.equal(notes.noteAt(list, { x: 1, y: 2 }).text, 'second', 'the newest at a cell wins');
  list = notes.editNote(list, list[1].id, 'changed');
  assert.equal(list[1].text, 'changed');
  assert.equal(notes.editNote(list, list[1].id, '').length, 1, 'an emptied note is removed');
  assert.deepEqual(notes.cleanNotes([{ x: 1.5, y: 0, text: 'a' }, { x: 0, y: 0, text: 'ok', color: 'red' }, null, 'x']).map((n) => n.color), ['#ffd24a']);
  assert.equal(notes.cleanNotes([{ x: 0, y: 0, text: 'y'.repeat(999) }])[0].text.length, notes.NOTE_MAX_CHARS);
});

test('B4.2 notes are stored by map folder and follow a new map into its folder', () => {
  const s = memStore();
  notes.writeNotes(s, null, notes.addNote([], { x: 0, y: 0 }, 'new map note'));
  assert.equal(notes.readNotes(s, null).length, 1);
  notes.moveNotes(s, null, 'my-map');
  assert.equal(notes.readNotes(s, null).length, 0);
  assert.equal(notes.readNotes(s, 'my-map')[0].text, 'new map note');
  notes.writeNotes(s, 'my-map', []);
  assert.equal(s.getItem(notes.notesKey('my-map')), null);
  s.setItem(notes.notesKey('bad'), '{oops');
  assert.deepEqual(notes.readNotes(s, 'bad'), []);
});

test('B4.3 notes never reach the game file', () => {
  const map = new AmpMap('With notes');
  map.set('blocks', '0,0', 'plate');
  map.notes = [{ id: 'n1', x: 0, y: 0, text: 'SECRET NOTE', color: '#ffd24a' }];
  const json = toMapJson(map);
  assert.ok(!JSON.stringify(json).includes('SECRET NOTE'));
  assert.ok(!JSON.stringify(json).includes('"notes"'));
  // the editor's amp block never grows a notes field, even from a file that had one
  const back = fromMapJson({ ...json, amp: { ...json.amp, notes: [{ x: 0, y: 0, text: 'y' }] } });
  assert.equal(toMapJson(back).amp.notes, undefined);
});

// ---- B5 ghost ----

test('B5.1 the ghost covers the brush footprint for paint only, never while pressed', () => {
  const state = { content: 'blocks', brush: 'plate', size: 3, draft: 'plate' };
  const g = ghostPlan('paint', state, { x: 10, y: 10 }, false);
  assert.equal(g.cells.length, 9);
  assert.deepEqual(g.cells[0], { x: 9, y: 9 });
  assert.equal(g.value, 'plate');
  assert.equal(ghostPlan('paint', state, { x: 0, y: 0 }, true), null);
  assert.equal(ghostPlan('erase', state, { x: 0, y: 0 }, false), null);
  assert.equal(ghostPlan('paint', state, null, false), null);
  assert.equal(ghostPlan('paint', { ...state, content: 'movers', brush: 'x' }, { x: 0, y: 0 }, false), null);
  assert.equal(ghostPlan('paint', { content: 'spikes', brush: 'spike', size: 4, draft: 'spike:a' }, { x: 0, y: 0 }, false).cells.length, 1, 'one per cell kinds ignore the size');
});

// ---- B6 map info ----

test('B6.1 tags are read from the description and added / removed in it', () => {
  assert.equal(info.normalizeTag('#Speed-Run'), 'speed-run');
  assert.equal(info.normalizeTag('1abc'), '');
  assert.equal(info.addTag('', 'hard'), '#hard');
  assert.equal(info.addTag('A tricky map.', '#hard'), 'A tricky map.\n\n#hard');
  assert.equal(info.addTag('A tricky map.\n\n#hard', 'short'), 'A tricky map.\n\n#hard #short');
  assert.equal(info.addTag('A tricky map. #hard', 'HARD'), 'A tricky map. #hard', 'no repeats');
  assert.equal(info.removeTag('A #hard tricky map.\n\n#hard #short', 'hard'), 'A tricky map.\n\n#short');
  assert.equal(info.removeTag('#hardcore is not #hard', 'hard'), '#hardcore is not');
  assert.deepEqual(info.extractTags(info.addTag('x', 'speed')), ['speed']);
});

test('B6.2 the card blurb drops the tag line and is cut short; too long is flagged', () => {
  assert.equal(info.cardBlurb('Jump over\nthe pit.\n\n#hard #short'), 'Jump over the pit.');
  assert.equal(info.cardBlurb('a'.repeat(200), 20).length, 20);
  assert.equal(info.cardBlurb('#only #tags'), '');
  assert.equal(info.descriptionIssue('fine'), null);
  assert.match(info.descriptionIssue('x'.repeat(info.DESCRIPTION_MAX + 1)), /over/);
});

test('B6.3 the description round-trips through the map file', () => {
  const map = new AmpMap('Described');
  map.description = 'Short and mean. #hard';
  assert.equal(fromMapJson(toMapJson(map)).description, 'Short and mean. #hard');
});

// ---- B7 best times ----

test('B7.1 a best time per course is kept per map and only improves', () => {
  const s = memStore();
  assert.deepEqual(best.recordFinish(s, 'm', 'c1', 600), { best: 600, improved: true, previous: null });
  assert.deepEqual(best.recordFinish(s, 'm', 'c1', 700), { best: 600, improved: false, previous: 600 });
  assert.deepEqual(best.recordFinish(s, 'm', 'c1', 540), { best: 540, improved: true, previous: 600 });
  best.recordFinish(s, 'm', 'c2', 999);
  best.recordFinish(s, 'other', 'c1', 1);
  assert.deepEqual(best.readBest(s, 'm'), { c1: 540, c2: 999 });
  best.clearBest(s, 'm', 'c2');
  assert.deepEqual(best.readBest(s, 'm'), { c1: 540 });
  best.recordFinish(s, null, 'c1', 300);
  best.moveBest(s, null, 'm');
  assert.deepEqual(best.readBest(s, 'm'), { c1: 300 });
  assert.deepEqual(best.readBest(s, null), {});
  assert.equal(best.recordFinish(s, 'm', 'c1', 0).improved, false);
});

test('B7.2 times format as seconds and the timed course is the first with an end gate', () => {
  assert.equal(best.formatTime(741), '12.35s');
  assert.equal(best.formatTime(3750), '1:02.50');
  const map = new AmpMap();
  assert.equal(best.timedCourse(map), null);
  map.set('course', 'c2:end', { x: 5, y: 0 });
  map.set('course', 'start', { x: 0, y: 0 });
  assert.equal(best.timedCourse(map), 'c2');
  map.set('course', 'end', { x: 9, y: 0 });
  assert.equal(best.timedCourse(map), 'c1');
});

// ---- B8 heatmap ----

test('B8.1 deaths bin into squares, busiest first, with a capped log', () => {
  const h = heat.binDeaths([{ x: 5, y: 5 }, { x: 10, y: 30 }, { x: 40, y: 0 }, { x: NaN, y: 0 }, { x: -1, y: -1 }]);
  assert.equal(h.total, 4);
  assert.equal(h.max, 2);
  assert.deepEqual(h.bins[0], { x: 0, y: 0, count: 2 });
  assert.ok(h.bins.some((b) => b.x === -32 && b.y === -32));
  assert.deepEqual(heat.binDeaths([]), { bins: [], max: 0, total: 0 });
  assert.match(heat.heatColor(0), /^rgba\(255,220,40,0\.25\)$/);
  assert.match(heat.heatColor(1), /^rgba\(255,0,40,0\.75\)$/);
  const log = heat.addDeaths([{ x: 1, y: 1 }], [{ x: 2, y: 2 }, { x: 3, y: 3 }], 2);
  assert.deepEqual(log, [{ x: 2, y: 2 }, { x: 3, y: 3 }]);
});

// ---- B9 versions ----

test('B9.1 saves are kept newest first, capped at 20, without repeats', () => {
  const s = memStore();
  for (let i = 0; i < 25; i++) ver.pushVersion(s, 'm', { at: i, name: 'v' + i, map: '{"i":' + i + '}' });
  const list = ver.readVersions(s, 'm');
  assert.equal(list.length, ver.VERSIONS_MAX);
  assert.equal(list[0].name, 'v24');
  assert.equal(list.at(-1).name, 'v5');
  assert.equal(ver.pushVersion(s, 'm', { at: 99, name: 'same', map: '{"i":24}' }).length, 20);
  assert.equal(ver.readVersions(s, 'm')[0].at, 24, 'an unchanged save is not stored twice');
});

test('B9.2 the size budget, the map cap and a full storage are respected', () => {
  const big = 'x'.repeat(250 * 1024);
  const capped = ver.capVersions([{ at: 3, name: 'a', map: big }, { at: 2, name: 'b', map: big }, { at: 1, name: 'c', map: big }]);
  assert.deepEqual(capped.map((v) => v.at), [3, 2], 'the oldest go first past the budget');
  assert.deepEqual(ver.capVersions([{ at: 1, name: 'huge', map: 'x'.repeat(ver.VERSIONS_BUDGET) }]), []);
  const s = memStore();
  for (let i = 0; i < ver.VERSION_MAPS + 2; i++) ver.pushVersion(s, 'map' + i, { at: i, name: 'n', map: '{}' });
  assert.equal(ver.readVersions(s, 'map0').length, 0, 'the map saved longest ago lost its history');
  assert.equal(ver.readVersions(s, 'map' + (ver.VERSION_MAPS + 1)).length, 1);
  // a storage that fills up: the oldest saves of this map drop until it fits
  const tight = memStore(3000);
  for (let i = 0; i < 5; i++) ver.pushVersion(tight, 't', { at: i, name: 'n', map: String(i).repeat(600) });
  const kept = ver.readVersions(tight, 't');
  assert.ok(kept.length >= 1 && kept.length < 5);
  assert.equal(kept[0].at, 4);
  ver.moveVersions(s, 'map5', 'renamed');
  assert.equal(ver.readVersions(s, 'renamed').length, 1);
  assert.equal(ver.readVersions(s, 'map5').length, 0);
});

// ---- B10 select all of a kind ----

test('B10.1 select all of a kind, or everything like the selection, in usable layers only', () => {
  const map = new AmpMap();
  map.set('spikes', '0,0', 'spike:a'); map.set('spikes', '1,0', 'dark:a'); map.set('spikes', '2,0', 'spike:1');
  map.set('blocks', '0,1', 'plate');
  map.set('course', 'start', { x: 0, y: 0 });
  assert.deepEqual(sk.selectableKinds(map).map((k) => k.id + ':' + k.count), ['blocks:1', 'spikes:3']);
  assert.equal(sk.membersOfKind(map, 'spikes').length, 3);
  assert.deepEqual(sk.kindOfSelection(map, { layer: 'spikes', key: '0,0' }), { content: 'spikes', brush: 'spike' });
  assert.deepEqual(sk.membersOfKind(map, 'spikes', 'spike').map((m) => m.key), ['0,0', '2,0']);
  assert.equal(sk.kindOfSelection(map, { layer: 'course', key: 'start' }), null);
  assert.deepEqual(sk.membersOfKind(map, 'course'), []);
  map.layerDefs.find((l) => l.id === 'main').visible = false;
  assert.deepEqual(sk.membersOfKind(map, 'spikes'), [], 'a hidden layer is left out');
});
