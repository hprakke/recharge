// #39 quicker Library navigation: status filter, matches in other tabs, number-key tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesElsewhere, matchesStatus, readStatus, statusCounts, tabForKey } from '../../next/src/Recharge.App/ui/lib/libraryNav.js';

const item = (kind, name, status = null, local = false) => ({ kind, id: name, name, status, local });
const items = [
  item('maps', 'Lava run', 'installed'),
  item('maps', 'Lava cave', 'update'),
  item('maps', 'Ice'),
  item('mods', 'Lava physics'),
  item('skins', 'Lava skin', null, true),
  item('playlists', 'Lava mix'),
];

test('39.1 status filter: installed includes updatable and local items', () => {
  assert.deepEqual(items.filter((i) => matchesStatus(i, 'installed')).map((i) => i.name), ['Lava run', 'Lava cave', 'Lava skin']);
  assert.deepEqual(items.filter((i) => matchesStatus(i, 'updates')).map((i) => i.name), ['Lava cave']);
  assert.deepEqual(items.filter((i) => matchesStatus(i, 'new')).map((i) => i.name), ['Ice', 'Lava physics', 'Lava mix']);
  assert.equal(items.filter((i) => matchesStatus(i, 'any')).length, items.length);
});

test('39.2 status counts', () => {
  assert.deepEqual(statusCounts(items), { any: 6, installed: 3, updates: 1, new: 3 });
});

test('39.3 unknown status falls back to any', () => {
  assert.equal(readStatus('bogus'), 'any');
  assert.equal(readStatus(undefined), 'any');
  assert.equal(readStatus('updates'), 'updates');
});

test('39.4 search hints list other tabs with matches, most first, never the All tab', () => {
  const groups = {
    all: ['maps', 'mods', 'skins', 'backgrounds', 'playlists', 'games'],
    maps: ['maps'], mods: ['mods'], skins: ['skins'], backgrounds: ['backgrounds', 'playlists'], games: ['games'],
  };
  const lava = (i) => i.name.startsWith('Lava');
  assert.deepEqual(matchesElsewhere(items, 'mods', groups, lava), [
    { group: 'maps', count: 2 }, { group: 'skins', count: 1 }, { group: 'backgrounds', count: 1 },
  ]);
  assert.deepEqual(matchesElsewhere(items, 'maps', groups, (i) => i.name === 'Ice'), []);
});

test('39.5 number keys pick tabs; modifiers and other keys do not', () => {
  const tabs = ['all', 'maps', 'mods'];
  assert.equal(tabForKey('2', tabs), 'maps');
  assert.equal(tabForKey('4', tabs), null);
  assert.equal(tabForKey('0', tabs), null);
  assert.equal(tabForKey('a', tabs), null);
  assert.equal(tabForKey('1', tabs, { ctrl: true }), null);
});
