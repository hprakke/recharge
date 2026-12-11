// Library overnight (L1-L15): favourites, recents, prefs, author/tag filters, random pick, grid keys, queue plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTags, FAV_KEY, gridStep, hasTag, isFavourite, matchesAuthor, moreByAuthor, pickRandom, pushRecent, queuePlan, readChoice,
  readList, readTabSorts, sortForTab, TAB_SORT_KEY, toggleFavourite, toggleInList, topTags, writeList,
} from '../../next/src/Recharge.App/ui/lib/libraryNav.js';
import { SORTS, sortItems } from '../../next/src/Recharge.App/ui/lib/library.js';

function memoryStore(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test('L1.1 favourites toggle on and off and are saved', () => {
  const store = memoryStore();
  assert.equal(isFavourite('maps:a', store), false);
  assert.equal(toggleFavourite('maps:a', store), true);
  assert.equal(isFavourite('maps:a', store), true);
  assert.deepEqual(JSON.parse(store.data[FAV_KEY]), ['maps:a']);
  assert.equal(toggleFavourite('maps:a', store), false);
  assert.deepEqual(readList(store, FAV_KEY), []);
});

test('L1.2 unreadable or missing storage is an empty list, never a throw', () => {
  assert.deepEqual(readList(memoryStore({ [FAV_KEY]: '{nope' }), FAV_KEY), []);
  assert.deepEqual(readList(memoryStore({ [FAV_KEY]: '[1,"maps:b",null]' }), FAV_KEY), ['maps:b']);
  assert.deepEqual(readList(null, FAV_KEY), []);
  assert.equal(toggleFavourite('x', null), true); // no storage: still answers, just not remembered
  assert.deepEqual(toggleInList(['a', 'b'], 'a'), ['b']);
});

test('L2 recently viewed: newest first, no duplicates, at most RECENT_MAX (10 since J2)', () => {
  let list = [];
  for (const key of ['a', 'b', 'c', 'a']) list = pushRecent(list, key);
  assert.deepEqual(list, ['a', 'c', 'b']);
  for (let i = 0; i < 12; i += 1) list = pushRecent(list, 'k' + i);
  assert.equal(list.length, 10);
  assert.equal(list[0], 'k11');
  const store = memoryStore();
  writeList(store, 'r', list);
  assert.deepEqual(readList(store, 'r'), list);
});

test('L3/L4 density and layout read back, unknown values fall back to the default', () => {
  assert.equal(readChoice('compact', ['comfortable', 'compact']), 'compact');
  assert.equal(readChoice(null, ['comfortable', 'compact']), 'comfortable');
  assert.equal(readChoice('huge', ['grid', 'list']), 'grid');
});

test('L5 sort by author: A-Z ignoring case, nameless last, by name within an author', () => {
  assert.ok(SORTS.includes('author'));
  const items = [
    { name: 'Z', author: 'bob' }, { name: 'B', author: 'Alice' }, { name: 'X', author: '' }, { name: 'A', author: 'alice' },
  ].map((i) => ({ ...i, createdAt: '', updatedAt: '' }));
  assert.deepEqual(sortItems(items, 'author').map((i) => i.name), ['A', 'B', 'Z', 'X']);
});

test('L6 author filter matches the name ignoring case and spaces; empty matches all', () => {
  assert.equal(matchesAuthor({ author: 'Flipped' }, ' flipped '), true);
  assert.equal(matchesAuthor({ author: 'Flipped' }, 'flip'), false);
  assert.equal(matchesAuthor({ author: 'anyone' }, ''), true);
});

test('L11 sort remembered per tab; invalid or missing falls back', () => {
  const store = memoryStore({ [TAB_SORT_KEY]: JSON.stringify({ maps: 'name', mods: 'bogus', skins: 3 }) });
  const sorts = readTabSorts(store);
  assert.deepEqual(sorts, { maps: 'name', mods: 'bogus' });
  assert.equal(sortForTab(sorts, 'maps', SORTS, 'new'), 'name');
  assert.equal(sortForTab(sorts, 'mods', SORTS, 'new'), 'new');
  assert.equal(sortForTab(sorts, 'games', SORTS, 'new'), 'new');
  assert.deepEqual(readTabSorts(memoryStore({ [TAB_SORT_KEY]: '[1]' })), {});
});

test('L12 random pick: in range, avoids the last pick when it can, null for nothing', () => {
  const items = ['a', 'b', 'c'];
  assert.equal(pickRandom(items, () => 0), 'a');
  assert.equal(pickRandom(items, () => 0.9999), 'c');
  assert.equal(pickRandom(items, () => 0, 'a'), 'b');
  assert.equal(pickRandom(['only'], () => 0.5, 'only'), 'only');
  assert.equal(pickRandom([], () => 0), null);
});

test('L13 #tags: letters first, lower case, no duplicates, not mid-word or in entities', () => {
  assert.deepEqual(extractTags('A fast #Speedrun map. #hard #speedrun #1 a#b &#39; (#co-op)'), ['speedrun', 'hard', 'co-op']);
  assert.deepEqual(extractTags('trailing #tag- here'), ['tag']);
  assert.equal(hasTag({ description: 'so #Hard' }, 'hard'), true);
  assert.equal(hasTag({ description: 'nothing' }, 'hard'), false);
  assert.equal(hasTag({ description: 'nothing' }, ''), true);
  const items = [{ description: '#b #a' }, { description: '#a' }, { description: '#c' }];
  assert.deepEqual(topTags(items, 2), [{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }]);
});

test('L10 grid keys: move within the grid, stop at edges, short last row', () => {
  // 7 cards, 3 per row:  0 1 2 / 3 4 5 / 6
  assert.equal(gridStep(0, 7, 3, 'ArrowRight'), 1);
  assert.equal(gridStep(1, 7, 3, 'ArrowDown'), 4);
  assert.equal(gridStep(4, 7, 3, 'ArrowUp'), 1);
  assert.equal(gridStep(1, 7, 3, 'ArrowUp'), null);
  assert.equal(gridStep(0, 7, 3, 'ArrowLeft'), null);
  assert.equal(gridStep(6, 7, 3, 'ArrowRight'), null);
  assert.equal(gridStep(5, 7, 3, 'ArrowDown'), 6); // into the short last row
  assert.equal(gridStep(6, 7, 3, 'ArrowDown'), null);
  assert.equal(gridStep(3, 7, 3, 'End'), 6);
  assert.equal(gridStep(3, 7, 3, 'Home'), 0);
  assert.equal(gridStep(0, 7, 3, 'Enter'), null);
  assert.equal(gridStep(0, 3, 1, 'ArrowDown'), 1); // list view: one column
});

test('L9 queue plan splits installs, updates and removable items', () => {
  const items = [
    { id: 'new', status: null }, { id: 'upd', status: 'update' }, { id: 'have', status: 'installed' }, { id: 'local', status: 'installed' },
  ];
  const can = (i) => ({
    canInstall: i.status !== 'installed',
    canRemove: i.status !== null && i.id !== 'local',
  });
  const plan = queuePlan(items, can);
  assert.deepEqual(plan.install.map((i) => i.id), ['new']);
  assert.deepEqual(plan.update.map((i) => i.id), ['upd']);
  assert.deepEqual(plan.remove.map((i) => i.id), ['upd', 'have']);
});

test('L15 more by author: same author, not itself, no local items, newest first, capped', () => {
  const all = [
    { kind: 'maps', id: '1', author: 'Ann', local: false, createdAt: '2026-01-01' },
    { kind: 'maps', id: '2', author: 'ann', local: false, createdAt: '2026-03-01' },
    { kind: 'skins', id: '1', author: 'Ann', local: false, createdAt: '2026-02-01' },
    { kind: 'maps', id: '3', author: 'Bob', local: false, createdAt: '2026-04-01' },
    { kind: 'maps', id: '4', author: 'Ann', local: true, createdAt: '2026-05-01' },
    { kind: 'maps', id: '2', author: 'Ann', local: false, createdAt: '2026-03-01' },
  ];
  const self = { kind: 'maps', id: '1', author: 'Ann' };
  assert.deepEqual(moreByAuthor(all, self, 6).map((i) => i.kind + ':' + i.id), ['maps:2', 'skins:1']);
  assert.equal(moreByAuthor(all, self, 1).length, 1);
  assert.deepEqual(moreByAuthor(all, { kind: 'maps', id: 'x', author: '' }, 6), []);
});
