import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CollabSession, batchOps, readOp, SNAP_LAYER } from '../../next/src/Recharge.App/ui/amp/collab/session.js';
import { AmpMap } from '../../next/src/Recharge.App/ui/amp/core/map.js';
import { mergeAuthors, toMapJson, fromMapJson } from '../../next/src/Recharge.App/ui/amp/model.js';

/** A fake server room: whatever one session sends goes to the others, stamped with the sender (like AmpRooms.Relay). */
function room() {
  const members = [];
  const queue = [];
  const join = (name, map, opts = {}) => {
    let t = 0;
    const s = new CollabSession('ROOM', name, map, { send: (type, payload) => queue.push({ from: name, type, payload }) }, { now: () => (t += 1000), ...opts });
    members.push(s);
    return s;
  };
  const deliver = () => {
    while (queue.length) {
      const { from, type, payload } = queue.shift();
      for (const m of members) if (m.me !== from) m.receive({ type, from, ...payload });
    }
  };
  return { join, deliver };
}

test('29.1 an edit on one side shows on the other, removals too', () => {
  const r = room();
  const a = r.join('Ann', new AmpMap()), b = r.join('Bob', new AmpMap());
  a.map.set('blocks', '1,2', 'plate');
  a.map.set('blocks', '3,4', 'plate');
  a.flush(); r.deliver();
  assert.equal(b.map.get('blocks', '1,2'), 'plate');
  a.map.set('blocks', '1,2', undefined);
  a.flush(); r.deliver();
  assert.equal(b.map.has('blocks', '1,2'), false);
  assert.equal(b.map.get('blocks', '3,4'), 'plate');
});

test('29.2 applying remote edits does not echo them back', () => {
  const r = room();
  const a = r.join('Ann', new AmpMap()), b = r.join('Bob', new AmpMap());
  a.map.set('blocks', '0,0', 'plate');
  a.flush(); r.deliver();
  assert.equal(b.hasPending, false);
  assert.equal(b.flush(), 0);
});

test('29.3 a cell edited twice before a flush sends only the last value', () => {
  const sent = [];
  const s = new CollabSession('R', 'Ann', new AmpMap(), { send: (t, p) => sent.push(p) });
  s.map.set('blocks', '0,0', 'a');
  s.map.set('blocks', '0,0', 'b');
  s.flush();
  assert.deepEqual(sent[0].ops, [{ l: 'blocks', k: '0,0', v: 'b' }]);
});

test('29.4 my unsent edit beats an older remote edit of the same cell', () => {
  const r = room();
  const a = r.join('Ann', new AmpMap()), b = r.join('Bob', new AmpMap());
  a.map.set('blocks', '5,5', 'from-ann');
  a.flush();
  b.map.set('blocks', '5,5', 'from-bob');   // not flushed yet
  r.deliver();
  assert.equal(b.map.get('blocks', '5,5'), 'from-bob');
  b.flush(); r.deliver();
  assert.equal(a.map.get('blocks', '5,5'), 'from-bob');
});

test('29.5 batches stay under the socket frame limit; big pastes spread over flushes', () => {
  const ops = Array.from({ length: 3000 }, (_, i) => ({ l: 'blocks', k: i + ',0', v: 'plate' }));
  const batches = batchOps(ops, 12000);
  assert.ok(batches.length > 2);
  for (const b of batches) assert.ok(JSON.stringify(b).length <= 12000);
  assert.equal(batches.flat().length, 3000);
  const sent = [];
  const s = new CollabSession('R', 'Ann', new AmpMap(), { send: (t, p) => sent.push(p) });
  for (const o of ops) s.map.set(o.l, o.k, o.v);
  assert.equal(s.flush(2), 2);
  assert.ok(s.hasPending);
  while (s.hasPending) s.flush(2);
  assert.equal(sent.flatMap((p) => p.ops).length, 3000);
});

test('29.6 untrusted ops are checked; unknown layers ignored', () => {
  assert.equal(readOp(null), null);
  assert.equal(readOp({ l: 'x'.repeat(65), k: '1', v: 1 }), null);
  assert.equal(readOp({ l: 'blocks', k: '1' }), null);
  assert.deepEqual(readOp({ l: 'blocks', k: '1', d: 1, v: 9 }), { l: 'blocks', k: '1', d: 1 });
  const s = new CollabSession('R', 'Ann', new AmpMap(), { send() {} }, { knownLayer: (l) => l === 'blocks' });
  s.receive({ type: 'amp.ops', from: 'Bob', ops: [{ l: 'evil', k: '1', v: 1 }, { l: 'blocks', k: '1', v: 'plate' }, 'junk'] });
  assert.equal(s.map.has('evil', '1'), false);
  assert.equal(s.map.get('blocks', '1'), 'plate');
});

test('29.7 a joiner holds edits until its snapshot is in, and hears the snapshot marker', () => {
  let rev = 0;
  const s = new CollabSession('R', 'Bob', new AmpMap(), { send() {} }, { onSnapshot: (r) => { rev = r; } });
  s.hold();
  s.receive({ type: 'amp.ops', from: 'Ann', ops: [{ l: SNAP_LAYER, k: '7', v: 1 }, { l: 'blocks', k: '2,2', v: 'plate' }] });
  assert.equal(rev, 7);
  assert.equal(s.map.has('blocks', '2,2'), false);
  const loaded = new AmpMap();
  s.attach(loaded);
  s.release();
  assert.equal(loaded.get('blocks', '2,2'), 'plate');
  assert.equal(loaded.has(SNAP_LAYER, '7'), false);
});

test('30.1 everyone who edits becomes an author, saved in the map file', () => {
  const s = new CollabSession('R', 'Ann', new AmpMap(), { send() {} });
  s.receive({ type: 'amp.roster', members: ['Ann', 'Bob'], authors: ['Ann'], owner: 'Ann' });
  s.receive({ type: 'amp.ops', from: 'Bob', ops: [{ l: 'blocks', k: '0,0', v: 'plate' }] });
  assert.deepEqual(s.map.authors, ['Ann', 'Bob']);
  const back = fromMapJson(JSON.parse(JSON.stringify(toMapJson(s.map))));
  assert.deepEqual(back.authors, ['Ann', 'Bob']);
});

test('30.2 author lists are cleaned', () => {
  assert.deepEqual(mergeAuthors(['Ann'], ['ann', ' Bob ', 7, '', 'x'.repeat(50)]), ['Ann', 'Bob', 'x'.repeat(40)]);
});

test('29.8 cursors: throttled out, peers tracked in, gone when they leave the roster', () => {
  let t = 0;
  const sent = [];
  const s = new CollabSession('R', 'Ann', new AmpMap(), { send: (type) => sent.push(type) }, { now: () => t, cursorMs: 250 });
  t = 1000; assert.equal(s.cursor(1, 2), true);
  t = 1100; assert.equal(s.cursor(3, 4), false);
  s.receive({ type: 'amp.cursor', from: 'Bob', x: 10, y: 20 });
  assert.equal(s.livePeers().length, 1);
  s.receive({ type: 'amp.cursor', from: 'Ann', x: 0, y: 0 });
  assert.equal(s.livePeers().length, 1);
  s.receive({ type: 'amp.roster', members: ['Ann'], authors: [], owner: 'Ann' });
  assert.equal(s.livePeers().length, 0);
});
