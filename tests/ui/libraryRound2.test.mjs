// Library + Home round 2 (C1-C10): collections, played + rating, update changes, offline cache cap, what's new,
// map of the week, modpack codes, hidden items, J/K neighbours. C8 (recently installed) is skipped: the scan has no dates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addToCollection, CACHE_MAX_CHARS, cleanCollectionName, COLLECTIONS_KEY, COLLECTIONS_MAX, collectionsOf, decodeModpack, deleteCollection,
  encodeModpack, findCollection, fitsCache, formatSize, MODPACK_PREFIX, modpackKeys, neighbourKey, nextRating, planModpack, RATINGS_KEY,
  readCollections, readRatings, removeFromCollection, setRating, updateChangeRows, withoutHidden, writeCollections, writeRatings,
} from '../../next/src/Recharge.App/ui/lib/libraryNav.js';
import { featuredMap, isoWeek, offlineNote, whatsNewLines } from '../../next/src/Recharge.App/ui/lib/library.js';

function memoryStore(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test('C1.1 collections: add creates, names match ignoring case, no duplicate keys', () => {
  let cols = addToCollection([], '  Speed   maps ', 'maps:a');
  assert.deepEqual(cols, [{ name: 'Speed maps', keys: ['maps:a'] }]);
  cols = addToCollection(cols, 'speed MAPS', 'maps:b');
  cols = addToCollection(cols, 'Speed maps', 'maps:b');
  assert.deepEqual(cols, [{ name: 'Speed maps', keys: ['maps:a', 'maps:b'] }]);
  cols = addToCollection(cols, 'Chill', 'maps:a');
  assert.deepEqual(collectionsOf(cols, 'maps:a'), ['Speed maps', 'Chill']);
  assert.equal(findCollection(cols, 'chill')?.name, 'Chill');
  assert.equal(findCollection(cols, ''), null);
  assert.equal(addToCollection(cols, '   ', 'maps:z'), cols, 'an empty name changes nothing');
  assert.equal(cleanCollectionName('x'.repeat(60)).length, 40);
});

test('C1.2 collections: remove keeps the collection, delete drops it, the limit holds', () => {
  let cols = addToCollection(addToCollection([], 'A', 'mods:1'), 'B', 'mods:1');
  cols = removeFromCollection(cols, 'a', 'mods:1');
  assert.deepEqual(cols, [{ name: 'A', keys: [] }, { name: 'B', keys: ['mods:1'] }]);
  assert.deepEqual(deleteCollection(cols, 'B'), [{ name: 'A', keys: [] }]);
  let full = [];
  for (let i = 0; i < COLLECTIONS_MAX; i += 1) full = addToCollection(full, 'c' + i, 'k');
  assert.equal(addToCollection(full, 'one more', 'k'), full);
  assert.equal(addToCollection(full, 'c3', 'k2').find((c) => c.name === 'c3').keys.length, 2, 'existing ones still take items');
});

test('C1.3 collections are saved and bad storage reads as none', () => {
  const store = memoryStore();
  writeCollections(store, [{ name: 'Fav', keys: ['maps:a'] }]);
  assert.deepEqual(readCollections(store), [{ name: 'Fav', keys: ['maps:a'] }]);
  assert.deepEqual(readCollections(memoryStore({ [COLLECTIONS_KEY]: '{oops' })), []);
  assert.deepEqual(readCollections(memoryStore({ [COLLECTIONS_KEY]: '[{"name":""},{"name":"X","keys":[1,"a","a"]},{"name":"x"},null]' })), [{ name: 'X', keys: ['a'] }]);
  assert.deepEqual(readCollections(null), []);
});

test('C2 ratings: 1-5 kept, clicking the same star clears, junk ignored', () => {
  let r = setRating({}, 'maps:a', 4);
  assert.deepEqual(r, { 'maps:a': 4 });
  assert.deepEqual(setRating(r, 'maps:a', 0), {});
  assert.equal(setRating({}, 'k', 9).k, 5);
  assert.equal(setRating({}, 'k', 2.6).k, 3);
  assert.equal(nextRating(3, 3), 0);
  assert.equal(nextRating(3, 5), 5);
  const store = memoryStore();
  writeRatings(store, r);
  assert.deepEqual(readRatings(store), { 'maps:a': 4 });
  assert.deepEqual(readRatings(memoryStore({ [RATINGS_KEY]: '{"a":7,"b":2,"c":"3","d":1.5}' })), { b: 2 });
  assert.deepEqual(readRatings(memoryStore({ [RATINGS_KEY]: '[1]' })), {});
});

const update = (over = {}) => ({
  kind: 'mods', version: '1.2.0', revision: 3, status: 'update', updatedAt: '2026-11-02T10:00:00Z', createdAt: '2026-01-01T00:00:00Z', size: 3_565_158,
  installed: { folder: 'x', version: '1.0.0', revision: 2, enabled: true, linked: true }, ...over,
});

test('C3 update changes: version step, publish date and size; nothing without an update', () => {
  const fmt = (iso) => (iso ? iso.slice(0, 10) : '');
  assert.deepEqual(updateChangeRows(update(), fmt), [
    { label: 'Version', value: '1.0.0 → 1.2.0' }, { label: 'Published', value: '2026-11-02' }, { label: 'Download', value: '3.4 MB' },
  ]);
  // same version, new revision: the revision step
  assert.deepEqual(updateChangeRows(update({ version: '1.0.0' }), fmt)[0], { label: 'Revision', value: '2 → 3' });
  // maps: revisions, an unrecorded one counting as 1; no size, no date
  assert.deepEqual(updateChangeRows(update({ kind: 'maps', version: '', revision: 2, size: null, updatedAt: '', createdAt: '',
    installed: { folder: 'm', version: null, revision: null, enabled: null, linked: true } }), fmt), [{ label: 'Revision', value: '1 → 2' }]);
  assert.equal(updateChangeRows(update({ status: 'installed' }), fmt), null);
  assert.equal(updateChangeRows(update({ installed: null }), fmt), null);
  assert.equal(formatSize(2048), '2 KB');
  assert.equal(formatSize(null), '');
});

test('C4 offline: lists over the cap are not cached; the banner says how old they are', () => {
  assert.equal(fitsCache('x'.repeat(10)), true);
  assert.equal(fitsCache('x'.repeat(CACHE_MAX_CHARS + 1)), false);
  assert.equal(fitsCache('abc', 2), false);
  const now = Date.UTC(2026, 11, 11, 12);
  assert.match(offlineNote(now - 3 * 3_600_000, now), /can't be reached.*\(3 hours ago\)/);
  assert.doesNotMatch(offlineNote(0, now), /\(/);
});

test('C5 what\'s new: bullets first, else plain lines, at most n', () => {
  const notes = 'Recharge 0.4\r\n\r\n- Collections in the Library\n* Offline banner\n  • Map of the week\n- Fourth\n- Fifth';
  assert.deepEqual(whatsNewLines(notes, 4), ['Collections in the Library', 'Offline banner', 'Map of the week', 'Fourth']);
  assert.deepEqual(whatsNewLines('## Big update\nFaster start\n\n', 5), ['Big update', 'Faster start']);
  assert.deepEqual(whatsNewLines('', 3), []);
});

test('C6 map of the week: ISO weeks, stable all week, independent of list order', () => {
  assert.deepEqual(isoWeek(new Date(2026, 0, 1)), { year: 2026, week: 1 }); // a Thursday
  assert.deepEqual(isoWeek(new Date(2027, 0, 1)), { year: 2026, week: 53 }); // a Friday belongs to the last week
  assert.deepEqual(isoWeek(new Date(2024, 11, 30)), { year: 2025, week: 1 });
  assert.deepEqual(isoWeek(new Date(2026, 11, 11)), { year: 2026, week: 50 });
  const maps = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, kind: 'maps', local: false }));
  const monday = featuredMap(maps, new Date(2026, 11, 7));
  assert.ok(monday);
  assert.equal(featuredMap(maps.slice().reverse(), new Date(2026, 11, 13))?.id, monday.id, 'same pick all week, any order');
  const picks = new Set();
  for (let w = 0; w < 20; w += 1) picks.add(featuredMap(maps, new Date(2026, 0, 5 + 7 * w))?.id);
  assert.ok(picks.size > 1, 'it changes from week to week');
  assert.equal(featuredMap([{ id: 'x', kind: 'maps', local: true }], new Date()), null);
  assert.equal(featuredMap([], new Date()), null);
});

test('C7 modpack: round trip, junk rejected, plan splits install / have / missing', () => {
  const keys = modpackKeys([
    { kind: 'skins', id: 'zed', local: false }, { kind: 'mods', id: 'gun', local: false }, { kind: 'mods', id: 'gun', local: false },
    { kind: 'mods', id: 'mine', local: true }, { kind: 'maps', id: 'm1', local: false },
  ]);
  assert.deepEqual(keys, ['mods:gun', 'skins:zed']);
  const code = encodeModpack(keys);
  assert.ok(code.startsWith(MODPACK_PREFIX));
  assert.deepEqual(decodeModpack(code), { keys });
  assert.deepEqual(decodeModpack('  ' + code.slice(0, 12) + '\n' + code.slice(12) + ' '), { keys }, 'spaces and line breaks are ignored');
  assert.deepEqual(decodeModpack(code.slice(MODPACK_PREFIX.length)), { keys }, 'the prefix is optional');
  assert.deepEqual(decodeModpack(encodeModpack(['mods:ünï'])), { keys: ['mods:ünï'] });
  assert.ok('error' in decodeModpack(''));
  assert.ok('error' in decodeModpack('RCP1:!!!'));
  assert.ok('error' in decodeModpack(MODPACK_PREFIX + Buffer.from('{"a":1}').toString('base64')));
  assert.ok('error' in decodeModpack(MODPACK_PREFIX + Buffer.from('["maps:a","mods:","x"]').toString('base64')));
  const items = { 'mods:gun': { name: 'Gun', status: 'installed' }, 'skins:zed': { name: 'Zed', status: null }, 'mods:old': { name: 'Old', status: 'update' } };
  const plan = planModpack(['mods:gun', 'skins:zed', 'mods:old', 'mods:gone'], (key) => items[key] || null);
  assert.deepEqual(plan.install.map((i) => i.name), ['Zed', 'Old']);
  assert.deepEqual(plan.have.map((i) => i.name), ['Gun']);
  assert.deepEqual(plan.missing, ['mods:gone']);
});

test('C9 hidden items: left out unless shown', () => {
  const items = [{ kind: 'maps', id: 'a' }, { kind: 'maps', id: 'b' }, { kind: 'mods', id: 'a' }];
  assert.deepEqual(withoutHidden(items, new Set(['maps:a']), false).map((i) => i.kind + i.id), ['mapsb', 'modsa']);
  assert.equal(withoutHidden(items, new Set(['maps:a']), true).length, 3);
  assert.equal(withoutHidden(items, new Set(), false), items);
});

test('C10 J/K: next and previous in the list, null at the ends or for other keys', () => {
  const keys = ['maps:a', 'maps:b', 'maps:c'];
  assert.equal(neighbourKey(keys, 'maps:b', 'j'), 'maps:c');
  assert.equal(neighbourKey(keys, 'maps:b', 'K'), 'maps:a');
  assert.equal(neighbourKey(keys, 'maps:c', 'j'), null);
  assert.equal(neighbourKey(keys, 'maps:a', 'k'), null);
  assert.equal(neighbourKey(keys, 'maps:x', 'j'), null);
  assert.equal(neighbourKey(keys, 'maps:a', 'l'), null);
});
