// Amplifier editor features A1-A18: the DOM-free logic (autosave drafts, minimap maths, shortcuts, clipboard, stats,
// validation, templates, view prefs, recent maps, history labels, co-edit chat / follow / join link).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { AmpMap } = await ui('amp/core/map.js');
const draft = await ui('amp/core/autosave.js');
const mini = await ui('amp/core/minimap.js');
const { shortcutSheet } = await ui('amp/shortcuts.js');
const { TOOLS } = await ui('amp/tools/index.js');
const clip = await ui('amp/clipboard.js');
const { mapStats, validateMap, formatBytes } = await ui('amp/stats.js');
const { TEMPLATES, templateById } = await ui('amp/templates.js');
const prefs = await ui('amp/core/prefs.js');
const { History, describeStep } = await ui('amp/core/history.js');
const { CollabSession, joinLink, parseRoomCode, cleanChat, CHAT_MAX_CHARS } = await ui('amp/collab/session.js');
const { toMapJson, fromMapJson, sameMap } = await ui('amp/model.js');

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

// ---- A1 autosave ----

test('A1.1 a draft round-trips per map and a new map has its own key', () => {
  const s = memStore();
  assert.ok(draft.writeDraft(s, { mapId: 'my-map', name: 'Mine', at: 1000, map: '{"a":1}' }));
  assert.ok(draft.writeDraft(s, { mapId: '', name: 'Fresh', at: 1000, map: '{}' }));
  assert.deepEqual(draft.readDraft(s, 'my-map', 2000), { mapId: 'my-map', name: 'Mine', at: 1000, map: '{"a":1}' });
  assert.equal(draft.readDraft(s, null, 2000).name, 'Fresh');
  assert.equal(draft.readDraft(s, 'other', 2000), null);
  draft.clearDraft(s, 'my-map');
  assert.equal(draft.readDraft(s, 'my-map', 2000), null);
});

test('A1.2 stale, broken and oversized drafts are not offered', () => {
  const s = memStore();
  draft.writeDraft(s, { mapId: 'x', name: 'X', at: 0, map: '{}' });
  assert.equal(draft.readDraft(s, 'x', draft.DRAFT_MAX_AGE_MS + 1), null);
  assert.equal(s.m.size, 0, 'a stale draft is removed');
  s.setItem(draft.draftKey('y'), 'not json');
  assert.equal(draft.readDraft(s, 'y', 0), null);
  assert.equal(draft.writeDraft(s, { mapId: 'z', name: 'Z', at: 0, map: 'x'.repeat(draft.DRAFT_MAX_CHARS + 1) }), false);
  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  assert.equal(draft.writeDraft(full, { mapId: 'q', name: 'Q', at: 0, map: '{}' }), false);
});

test('A1.3 a draft of a real map restores the same map', () => {
  const m = new AmpMap('Draft');
  m.set('blocks', '0,0', 'plate');
  m.set('spikes', '3,0', { dir: 'up' });
  const s = memStore();
  draft.writeDraft(s, { mapId: 'd', name: m.name, at: 5, map: JSON.stringify(toMapJson(m)) });
  const back = fromMapJson(JSON.parse(draft.readDraft(s, 'd', 6).map));
  assert.ok(sameMap(m, back));
  assert.equal(draft.agoText(90 * 1000), '2 minutes ago');
});

// ---- A2 minimap ----

test('A2.1 the camera box sits inside the minimap and a click maps back to the level', () => {
  const view = { x: 0, y: 160, zoom: 1, width: 800, height: 600 };
  const f = mini.fitMinimap({ x0: -50, y0: -10, x1: 100, y1: 30 }, view, 220, 140);
  const box = mini.cameraBox(f, view);
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 220 + 1e-6 && box.y + box.h <= 140 + 1e-6, JSON.stringify(box));
  const [mx, my] = mini.toMini(f, 1234, -56);
  const [lx, ly] = mini.fromMini(f, mx, my);
  assert.ok(Math.abs(lx - 1234) < 1e-6 && Math.abs(ly + 56) < 1e-6);
  // the camera's centre is in the box's centre
  const [cx, cy] = mini.fromMini(f, box.x + box.w / 2, box.y + box.h / 2);
  assert.ok(Math.abs(cx - view.x) < 1e-6 && Math.abs(cy - view.y) < 1e-6);
});

test('A2.2 an empty map still has a camera box', () => {
  const view = { x: 0, y: 0, zoom: 2, width: 400, height: 300 };
  const f = mini.fitMinimap(null, view, 200, 100);
  const box = mini.cameraBox(f, view);
  assert.ok(box.w > 0 && box.h > 0);
});

// ---- A3 shortcuts ----

test('A3.1 the sheet lists every tool key and the editor keys, with no key bound twice in one group', () => {
  const sheet = shortcutSheet();
  const tools = sheet.find((g) => g.title === 'Tools').items.map((i) => i.keys);
  for (const t of TOOLS) assert.ok(tools.includes(t.hotkey), 'tool ' + t.id);
  const all = sheet.flatMap((g) => g.items.map((i) => i.keys)).join(' | ');
  for (const k of ['Ctrl+Z', 'Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Ctrl+D', 'Ctrl+S', 'M', '?', 'Shift+G', 'Delete', '[', ',', 'Esc']) assert.ok(all.includes(k), k);
  for (const g of sheet) assert.equal(new Set(g.items.map((i) => i.keys)).size, g.items.length, g.title);
  // a tool key is not reused by the view keys
  const view = sheet.find((g) => g.title === 'View').items.map((i) => i.keys);
  for (const t of TOOLS) assert.ok(!view.includes(t.hotkey), t.hotkey);
});

// ---- A4 / A13 clipboard ----

test('A4.1 copy keeps relative places and values; paste puts them at a new spot, in any map', () => {
  const a = new AmpMap();
  a.set('blocks', '5,5', 'plate');
  a.set('blocks', '6,5', 'panel');
  a.set('deco@front', '7,8', { id: 'x' });
  a.set('course', 'spawn', { x: 1, y: 1 });
  const c = clip.copySelection(a, [{ layer: 'blocks', key: '5,5' }, { layer: 'blocks', key: '6,5' }, { layer: 'deco@front', key: '7,8' }, { layer: 'course', key: 'spawn' }, { layer: 'blocks', key: '99,99' }]);
  assert.equal(c.items.length, 3, 'the course part and the missing cell are left out');
  assert.equal(c.w, 3); assert.equal(c.h, 4);
  const back = clip.parseClip(clip.serializeClip(c));
  assert.deepEqual(back, c);
  const b = new AmpMap();
  const edits = clip.pasteEdits(back, -10, 0, b);
  assert.deepEqual(edits.map((e) => e.layer + ' ' + e.key).sort(), ['blocks -10,0', 'blocks -9,0', 'deco@front -8,3']);
  // the value is a copy, not shared
  edits.find((e) => e.layer === 'deco@front').value.id = 'changed';
  assert.equal(a.get('deco@front', '7,8').id, 'x');
});

test('A4.2 a layer the target lacks falls back to main; a locked layer is skipped', () => {
  const c = { v: 1, w: 1, h: 1, items: [{ l: 'deco@front7', dx: 0, dy: 0, v: { id: 'x' } }, { l: 'blocks', dx: 0, dy: 0, v: 'plate' }] };
  const map = new AmpMap();
  assert.deepEqual(clip.pasteEdits(c, 0, 0, map).map((e) => e.layer), ['deco', 'blocks']);
  map.layerDefs.find((l) => l.id === 'main').locked = true;
  assert.deepEqual(clip.pasteEdits(c, 0, 0, map), []);
});

test('A4.3 junk is not a clip', () => {
  for (const t of [null, '', 'x', '{}', '{"v":1,"items":[]}', '{"v":2,"items":[{"l":"blocks","dx":0,"dy":0,"v":1}]}', '{"v":1,"items":[{"l":"course","dx":0,"dy":0,"v":1}]}']) assert.equal(clip.parseClip(t), null, String(t));
});

test('A13.1 a duplicate goes right beside the original', () => {
  const a = new AmpMap();
  a.set('blocks', '2,3', 'plate');
  a.set('blocks', '4,3', 'plate');
  const members = [{ layer: 'blocks', key: '2,3' }, { layer: 'blocks', key: '4,3' }];
  const c = clip.copySelection(a, members);
  const o = clip.selectionOrigin(members), off = clip.duplicateOffset(c);
  const keys = clip.pasteEdits(c, o.x + off.dx, o.y + off.dy, a).map((e) => e.key);
  assert.deepEqual(keys, ['5,3', '7,3']);
  for (const k of keys) assert.equal(a.has('blocks', k), false, 'lands on free cells');
});

// ---- A5 export sizing ----

test('A5.1 export size covers the map at one cell per 32 px, capped', () => {
  assert.equal(mini.exportSize(null), null);
  assert.deepEqual(mini.exportSize({ x0: 0, y0: 0, x1: 10, y1: 5 }), { width: 14 * 32, height: 9 * 32 });
  const big = mini.exportSize({ x0: 0, y0: 0, x1: 1000, y1: 10 }, 32, 4096);
  assert.equal(big.width, 4096);
  assert.ok(big.height < 4096);
  assert.equal(mini.exportFileName('My cool map!', 'map'), 'My-cool-map.png');
  assert.equal(mini.exportFileName('  ', 'view'), 'map-view.png');
});

// ---- A6 stats ----

test('A6.1 stats count each kind across editor layers and estimate the file size', () => {
  const m = new AmpMap();
  m.set('blocks', '0,0', 'plate');
  m.set('blocks@back', '1,0', 'plate');
  m.set('spikes', '2,0', { dir: 'up' });
  m.set('triggers', '3,3', { kind: 'kill', w: 64, h: 64 });
  m.set('movers', '9,9', { dx: 4, dy: 0, w: 2, h: 1 });
  const s = mapStats(m);
  assert.equal(s.tiles, 2); assert.equal(s.spikes, 1); assert.equal(s.triggers, 1); assert.equal(s.movers, 1);
  assert.equal(s.width, 10); assert.equal(s.height, 10);
  assert.ok(s.bytes > 100 && s.bytes === JSON.stringify(toMapJson(m)).length);
  assert.equal(mapStats(new AmpMap()).width, 0);
  assert.equal(formatBytes(2048), '2.0 KB');
});

// ---- A7 validation ----

const codes = (m) => validateMap(m).map((i) => i.code).sort();

test('A7.1 an empty map has no spawn and no finish; a template has neither problem', () => {
  assert.deepEqual(codes(new AmpMap()), ['no-finish', 'no-spawn']);
  assert.deepEqual(codes(templateById('floor').build()), []);
  assert.deepEqual(codes(templateById('room').build()), []);
});

test('A7.2 empty triggers: a group nothing belongs to, no group, no text, no size', () => {
  const m = templateById('floor').build();
  m.set('triggers', '0,5', { kind: 'show', w: 64, h: 64, group: 'doors' });
  m.set('triggers', '1,5', { kind: 'hide', w: 64, h: 64, group: '' });
  m.set('triggers', '2,5', { kind: 'message', w: 64, h: 64, text: '  ' });
  m.set('triggers', '3,5', { kind: 'kill', w: 0, h: 64 });
  assert.deepEqual(codes(m), ['trigger-empty', 'trigger-empty', 'trigger-empty', 'trigger-empty']);
  m.set('blocks', '10,10', { group: 'doors' });
  m.set('blocks', '10,10', undefined);
  m.set('objects', '10,10', { t: 'spring', group: 'doors' });
  assert.equal(codes(m).length, 3, 'the show trigger now has a group to act on');
});

test('A7.3 a trigger walled in by solid ground is unreachable', () => {
  const m = templateById('floor').build();
  for (let x = 20; x < 24; x++) for (let y = 3; y < 7; y++) m.set('blocks', x + ',' + y, 'plate');
  m.set('triggers', '21,4', { kind: 'kill', w: 64, h: 64 });
  assert.deepEqual(codes(m), ['trigger-unreachable']);
  m.set('blocks', '21,4', undefined);
  assert.deepEqual(codes(m), []);
});

test('A7.4 overlapping movers are reported once per pair; a lone course gate too', () => {
  const m = templateById('floor').build();
  m.set('movers', '0,10', { dx: 4, dy: 0, w: 3, h: 1 });
  m.set('movers', '1,10', { dx: 4, dy: 0, w: 3, h: 1 });
  m.set('movers', '20,10', { dx: 4, dy: 0, w: 3, h: 1 });
  assert.deepEqual(codes(m), ['mover-overlap']);
  m.set('course', 'c2:start', { x: 30, y: 0 });
  assert.ok(codes(m).includes('course-no-end'));
});

// ---- A15 templates ----

test('A15.1 templates build fresh maps that save and load', () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ['empty', 'floor', 'room']);
  for (const t of TEMPLATES) {
    const a = t.build('T'), b = t.build('T');
    assert.notEqual(a, b);
    assert.equal(a.name, 'T');
    assert.ok(sameMap(a, fromMapJson(toMapJson(a))), t.id);
  }
  assert.equal(templateById('empty').build().total('blocks'), 0);
  const room = templateById('room').build();
  assert.ok(room.has('blocks', '-24,5') && room.has('blocks', '24,5') && room.has('blocks', '0,16'));
});

// ---- A8 / A9 / A10 / A12 prefs ----

test('A8.1 recent maps: newest first, no repeats, capped', () => {
  let list = [];
  for (let i = 0; i < 12; i++) list = prefs.pushRecent(list, { id: 'm' + i, name: 'M' + i, at: i });
  assert.equal(list.length, prefs.RECENT_MAX);
  assert.equal(list[0].id, 'm11');
  list = prefs.pushRecent(list, { id: 'm5', name: 'again', at: 99 });
  assert.equal(list[0].name, 'again');
  assert.equal(list.filter((r) => r.id === 'm5').length, 1);
  const s = memStore();
  prefs.rememberRecent(s, { id: 'a', name: 'A', at: 1 });
  prefs.rememberRecent(s, { id: 'b', name: 'B', at: 2 });
  assert.deepEqual(prefs.readRecent(s).map((r) => r.id), ['b', 'a']);
  assert.deepEqual(prefs.forgetRecent(s, 'b').map((r) => r.id), ['a']);
  s.setItem(prefs.RECENT_KEY, '[{"id":5},null,{"id":"ok","name":"Ok","at":1}]');
  assert.deepEqual(prefs.readRecent(s).map((r) => r.id), ['ok']);
});

test('A9.1 view prefs default, clamp and survive a round trip', () => {
  const s = memStore();
  assert.deepEqual(prefs.readPrefs(s), prefs.DEFAULT_PREFS());
  prefs.writePrefs(s, { grid: false, gridAlpha: 0.4, minimap: true, hidden: ['tiles'] });
  assert.deepEqual(prefs.readPrefs(s), { grid: false, gridAlpha: 0.4, minimap: true, hidden: ['tiles'], snap: 16, ghost: true, notes: true, safeColors: false });
  s.setItem(prefs.PREFS_KEY, '{"gridAlpha":7,"hidden":["nope","movers"]}');
  assert.deepEqual(prefs.readPrefs(s), { grid: true, gridAlpha: 1, minimap: false, hidden: ['movers'], snap: 16, ghost: true, notes: true, safeColors: false });
});

test('A10.1 zoom presets and readout', () => {
  assert.deepEqual(prefs.ZOOM_PRESETS.map((z) => z.zoom), [null, 1, 2]);
  assert.equal(prefs.zoomText(1.5), '150%');
});

test('A12.1 hiding a kind hides its content layers', () => {
  assert.deepEqual([...prefs.hiddenLayers(['tiles'])].sort(), ['blocks', 'spikes']);
  assert.ok(prefs.hiddenLayers(['movers', 'triggers']).has('triggers'));
  assert.equal(prefs.hiddenLayers([]).size, 0);
  assert.deepEqual(prefs.toggleKind(['tiles'], 'tiles'), []);
  assert.deepEqual(prefs.toggleKind([], 'deco'), ['deco']);
});

// ---- A14 history ----

test('A14.1 the history lists labelled steps and how many are applied', () => {
  const h = new History();
  h.begin();
  h.record({ layer: 'blocks', key: '0,0', before: undefined, after: 'plate' });
  h.record({ layer: 'blocks', key: '1,0', before: undefined, after: 'plate' });
  h.end();
  h.record({ layer: 'triggers', key: '0,0', before: { w: 1 }, after: { w: 2 } });
  h.begin();
  h.record({ layer: 'spikes', key: '0,0', before: 'up', after: undefined });
  h.record({ layer: 'spikes', key: '1,0', before: undefined, after: 'up' });
  h.end();
  assert.deepEqual(h.list(), { steps: [{ label: 'Add 2 tiles', size: 2 }, { label: 'Edit trigger', size: 1 }, { label: 'Move 1 spike', size: 2 }], done: 3 });
  h.undo(); h.undo();
  assert.equal(h.list().done, 1);
  assert.equal(h.list().steps.length, 3, 'undone steps stay listed for redo');
  assert.equal(describeStep([{ layer: 'blocks@back', key: '0,0', before: 'a', after: undefined }]), 'Remove 1 tile');
  assert.equal(describeStep([{ layer: 'blocks', key: '0,0', before: undefined, after: 'a' }, { layer: 'deco', key: '0,0', before: undefined, after: {} }]), 'Add 2 things');
});

// ---- A16 / A17 / A18 co-edit ----

function pair() {
  const sent = [];
  let t = 0;
  const mk = (name) => new CollabSession('ROOM', name, new AmpMap(), { send: (type, payload) => sent.push({ from: name, type, payload }) }, { now: () => (t += 1000) });
  return { a: mk('Ann'), b: mk('Bob'), sent };
}

test('A16.1 chat lines go out, arrive once, and are cleaned', () => {
  const { a, b, sent } = pair();
  assert.equal(a.say('   '), null);
  const line = a.say(' hi\nthere ');
  assert.equal(line.text, 'hi there');
  assert.equal(a.chat.length, 1);
  const out = sent.find((s) => s.type === 'amp.chat');
  b.receive({ type: 'amp.chat', from: 'Ann', ...out.payload });
  assert.deepEqual(b.chat.map((l) => [l.from, l.text, l.mine]), [['Ann', 'hi there', false]]);
  // an echo of our own line, or junk, is ignored
  a.receive({ type: 'amp.chat', from: 'ann', text: 'hi there' });
  b.receive({ type: 'amp.chat', from: 'Eve', text: 42 });
  assert.equal(a.chat.length, 1); assert.equal(b.chat.length, 1);
  assert.equal(cleanChat('x'.repeat(500)).length, CHAT_MAX_CHARS);
});

test('A16.2 the chat keeps the last 100 lines', () => {
  const { b } = pair();
  for (let i = 0; i < 130; i++) b.receive({ type: 'amp.chat', from: 'Ann', text: 'line ' + i });
  assert.equal(b.chat.length, 100);
  assert.equal(b.chat[0].text, 'line 30');
});

test('A17.1 a cursor carries the view to follow; a cursor without one keeps the last view', () => {
  const { a, b, sent } = pair();
  a.cursor(10, 20, { x: 300.4, y: 400, zoom: 1.23456 });
  const out = sent.find((s) => s.type === 'amp.cursor');
  assert.deepEqual(out.payload, { x: 10, y: 20, vx: 300, vy: 400, vz: 1.235 });
  b.receive({ type: 'amp.cursor', from: 'Ann', ...out.payload });
  assert.deepEqual(b.peers.get('Ann').view, { x: 300, y: 400, zoom: 1.235 });
  b.receive({ type: 'amp.cursor', from: 'Ann', x: 1, y: 2 });
  assert.deepEqual(b.peers.get('Ann').view, { x: 300, y: 400, zoom: 1.235 });
  assert.equal(b.peers.get('Ann').x, 1);
  b.receive({ type: 'amp.cursor', from: 'Cy', x: 1, y: 2, vx: 1, vy: 1, vz: 0 });
  assert.equal(b.peers.get('Cy').view, undefined, 'a zero zoom is not a view');
});

test('A18.1 a join link and pasted codes give the room code', () => {
  assert.equal(joinLink('ABCDEFGH23'), '#/amp/new?join=ABCDEFGH23');
  assert.equal(parseRoomCode(joinLink('ABCDEFGH23')), 'ABCDEFGH23');
  assert.equal(parseRoomCode('recharge://app/index.html#/amp/new?join=abcdefgh23'), 'ABCDEFGH23');
  assert.equal(parseRoomCode(' abcde-fgh23 '), 'ABCDEFGH23');
  for (const bad of ['', 'short', 'ABCDEFGHI0', 'ABCDEFGHIL', '#/amp/new?join=nope']) assert.equal(parseRoomCode(bad), null, bad);
});
