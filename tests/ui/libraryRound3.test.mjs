// Library / Home / Notebook round 3 (J1-J10): compare, recently viewed (10), personal stats, daily map, notebook tags,
// pins and export, tag cloud, select all, author page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  authorProfile, compareRows, pushRecent, RECENT_MAX, selectableKeys, tagCloud,
} from '../../next/src/Recharge.App/ui/lib/libraryNav.js';
import {
  addUsage, DAILY_KEY, dailyMap, featuredMap, localDay, personalStats, readRerolls, readUsage, USAGE_KEY, usageText, writeRerolls,
} from '../../next/src/Recharge.App/ui/lib/library.js';
import {
  addNoteTag, allNoteTags, buildExport, cleanTag, exportFileName, NOTE_PINS_KEY, NOTE_TAGS_KEY, notesWithTag, noteTags, pinnedNotes, PINS_MAX,
  readNoteTags, readPins, removeNoteTag, togglePin, TAGS_PER_NOTE_MAX, writeNoteTags, writePins,
} from '../../next/src/Recharge.App/ui/notebook/personal.js';

function memoryStore(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

const item = (over = {}) => ({
  kind: 'maps', id: 'a', name: 'A', author: 'ann', version: '1.0', size: 2048, description: '', createdAt: '2026-01-02T10:00:00Z',
  updatedAt: '2026-03-04T10:00:00Z', status: null, local: false, ...over,
});

test('J1 compare: every field side by side, same-ness ignores case, unknowns are a dash', () => {
  const rows = compareRows(
    item({ description: 'fast #speed #Hard', status: 'installed' }),
    item({ id: 'b', author: 'ANN', version: '2.0', size: null, description: '#speed', updatedAt: 'not a date', status: 'update' }),
  );
  assert.deepEqual(rows.map((r) => r.label), ['Kind', 'Author', 'Version', 'Size', 'Tags', 'Uploaded', 'Updated', 'Status']);
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.equal(by.Author.same, true);
  assert.equal(by.Version.same, false);
  assert.deepEqual([by.Size.a, by.Size.b], ['2 KB', '—']);
  assert.deepEqual([by.Tags.a, by.Tags.b], ['#speed #hard', '#speed']);
  assert.deepEqual([by.Uploaded.a, by.Updated.b], ['2026-01-02', '—']);
  assert.deepEqual([by.Status.a, by.Status.b], ['Installed', 'Update available']);
  assert.equal(compareRows(item({ local: true, status: 'installed' }), item())[7].a, 'Installed (only on this computer)');
});

test('J2 recently viewed keeps the last 10, newest first, no duplicates', () => {
  assert.equal(RECENT_MAX, 10);
  let list = [];
  for (let i = 0; i < 14; i += 1) list = pushRecent(list, 'maps:' + i);
  assert.equal(list.length, 10);
  assert.equal(list[0], 'maps:13');
  list = pushRecent(list, 'maps:9');
  assert.equal(list[0], 'maps:9');
  assert.equal(list.filter((k) => k === 'maps:9').length, 1);
});

test('J3 personal stats: installed without built-in mods, played maps only, time counted and capped per tick', () => {
  const mine = [{ kind: 'maps', id: 'x', modId: null }, { kind: 'mods', id: 'recharge.maps', modId: 'recharge.maps' }, { kind: 'mods', id: 'm', modId: 'm' }];
  assert.deepEqual(personalStats(mine, ['maps:a', 'maps:a', 'mods:b', 'maps:c'], 7200.9), { installed: 2, mapsPlayed: 2, seconds: 7200 });
  assert.equal(personalStats(null, [], -5).installed, -1, 'unknown installed count');
  assert.equal(personalStats(null, [], -5).seconds, 0);
  const store = memoryStore({ [USAGE_KEY]: 'junk' });
  assert.equal(readUsage(store), 0);
  assert.equal(addUsage(store, 60), 60);
  assert.equal(addUsage(store, 100000), 180, 'a long gap (sleep) counts at most two ticks');
  assert.equal(addUsage(store, -30), 180);
  assert.equal(readUsage(store), 180);
  assert.equal(readUsage(null), 0);
  assert.equal(usageText(30), 'under a minute');
  assert.equal(usageText(60), '1 minute');
  assert.equal(usageText(59 * 60), '59 minutes');
  assert.equal(usageText(3600), '1 hour');
  assert.equal(usageText(9000), '2.5 hours');
});

test('J4 daily map: same all day, changes by day, ignores list order, rerolls step on and avoid the map of the week', () => {
  const maps = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].map((id) => ({ kind: 'maps', id, local: false }));
  maps.push({ kind: 'maps', id: 'local', local: true }, { kind: 'mods', id: 'mod', local: false });
  const morning = new Date(2026, 11, 11, 8);
  const night = new Date(2026, 11, 11, 23, 59);
  assert.equal(dailyMap(maps, morning).id, dailyMap(maps, night).id);
  assert.equal(dailyMap(maps.slice().reverse(), morning).id, dailyMap(maps, morning).id);
  const days = new Set();
  for (let d = 1; d <= 20; d += 1) days.add(dailyMap(maps, new Date(2026, 0, d)).id);
  assert.ok(days.size > 2, 'different days give different maps');
  assert.notEqual(dailyMap(maps, morning, 1).id, dailyMap(maps, morning, 0).id);
  assert.equal(dailyMap(maps, morning, 7).id, dailyMap(maps, morning, 0).id, 'wraps after a full round');
  const week = featuredMap(maps, morning);
  for (let r = 0; r < 7; r += 1) {
    const pick = dailyMap(maps, morning, r, week);
    assert.notEqual(pick.id, week.id);
    assert.ok(!pick.local && pick.kind === 'maps');
  }
  assert.equal(dailyMap([maps[0]], morning, 3, maps[0]).id, 'm1', 'the only map is still picked');
  assert.equal(dailyMap([], morning), null);
  const store = memoryStore();
  assert.equal(readRerolls(store, morning), 0);
  writeRerolls(store, morning, 3);
  assert.equal(readRerolls(store, night), 3);
  assert.equal(readRerolls(store, new Date(2026, 11, 12, 8)), 0, 'a new day starts over');
  assert.equal(readRerolls(memoryStore({ [DAILY_KEY]: '{oops' }), morning), 0);
  assert.equal(localDay(new Date(2026, 0, 5)), '2026-01-05');
});

test('J5 notebook tags: cleaned, per note and vault, combined with the vault\'s own, filterable', () => {
  assert.equal(cleanTag('  ##Speed Run! '), 'speed-run');
  assert.equal(cleanTag('guide/maps/'), 'guide/maps');
  assert.equal(cleanTag('x'.repeat(40)).length, 24);
  assert.equal(cleanTag('!!!'), '');
  let tags = addNoteTag({}, 'v', 'a.md', '#Todo');
  tags = addNoteTag(tags, 'v', 'a.md', 'todo');
  tags = addNoteTag(tags, 'v', 'a.md', '   ');
  tags = addNoteTag(tags, 'v', 'b.md', 'guide/maps');
  tags = addNoteTag(tags, 'w', 'a.md', 'other');
  assert.deepEqual(tags, { v: { 'a.md': ['todo'], 'b.md': ['guide/maps'] }, w: { 'a.md': ['other'] } });
  let full = {};
  for (let i = 0; i < TAGS_PER_NOTE_MAX + 3; i += 1) full = addNoteTag(full, 'v', 'n', 't' + i);
  assert.equal(full.v.n.length, TAGS_PER_NOTE_MAX);
  assert.deepEqual(removeNoteTag(removeNoteTag(tags, 'w', 'a.md', 'other'), 'v', 'a.md', 'todo'), { v: { 'b.md': ['guide/maps'] } });
  assert.equal(removeNoteTag(tags, 'v', 'a.md', 'nope'), tags);

  const notes = [
    { path: 'a.md', title: 'Alpha', tags: ['Todo', 'guide'] },
    { path: 'b.md', title: 'Beta' },
    { path: 'c.md', title: 'Charlie', tags: ['guide/skins'] },
  ];
  assert.deepEqual(noteTags(notes[0], tags.v), ['todo', 'guide']);
  assert.deepEqual(allNoteTags(notes, tags.v), [
    { tag: 'guide', count: 1 }, { tag: 'guide/maps', count: 1 }, { tag: 'guide/skins', count: 1 }, { tag: 'todo', count: 1 },
  ]);
  assert.deepEqual(notesWithTag(notes, tags.v, 'guide').map((n) => n.title), ['Alpha', 'Beta', 'Charlie'], 'a parent tag takes its children');
  assert.deepEqual(notesWithTag(notes, tags.v, '#guide/maps').map((n) => n.title), ['Beta']);
  assert.deepEqual(notesWithTag(notes, tags.v, ''), []);

  const store = memoryStore();
  writeNoteTags(store, tags);
  assert.deepEqual(readNoteTags(store), tags);
  assert.deepEqual(readNoteTags(memoryStore({ [NOTE_TAGS_KEY]: '{"v":{"a":["OK",1,"ok",""]},"x":[1],"y":{"b":"no"}}' })), { v: { a: ['ok'] } });
  assert.deepEqual(readNoteTags(memoryStore({ [NOTE_TAGS_KEY]: 'nope' })), {});
});

test('J6 notebook pins: newest pin first, toggles off, capped, only notes that still exist', () => {
  let pins = togglePin({}, 'v', 'a.md');
  pins = togglePin(pins, 'v', 'b.md');
  assert.deepEqual(pins, { v: ['b.md', 'a.md'] });
  pins = togglePin(pins, 'v', 'b.md');
  assert.deepEqual(pins, { v: ['a.md'] });
  assert.deepEqual(togglePin(pins, 'v', 'a.md'), {});
  let many = {};
  for (let i = 0; i < PINS_MAX + 5; i += 1) many = togglePin(many, 'v', 'n' + i);
  assert.equal(many.v.length, PINS_MAX);
  assert.equal(many.v[0], 'n' + (PINS_MAX + 4));
  const byPath = new Map([['a.md', { path: 'a.md' }], ['c.md', { path: 'c.md' }]]);
  assert.deepEqual(pinnedNotes(byPath, ['gone.md', 'c.md', 'a.md']).map((n) => n.path), ['c.md', 'a.md']);
  assert.deepEqual(pinnedNotes(byPath, undefined), []);
  const store = memoryStore();
  writePins(store, { v: ['a.md', 'a.md', 'b.md'] });
  assert.deepEqual(readPins(store), { v: ['a.md', 'b.md'] });
  assert.deepEqual(readPins(memoryStore({ [NOTE_PINS_KEY]: '[1,2]' })), {});
});

test('J7 notebook export: one Markdown file with contents, each note under its title, frontmatter dropped, code kept', () => {
  const md = buildExport('Recharge Vault', [
    { path: 'z/last.md', title: 'Last', text: 'plain' },
    { path: 'a/first.md', title: 'First', text: '---\ntags: [x]\n---\r\n# Heading\r\n```\r\n# not a heading\r\n```\r\n#hashtag\r\n', tags: ['x', 'y'] },
  ], '2026-12-11');
  const lines = md.split('\n');
  assert.equal(lines[0], '# Recharge Vault');
  assert.ok(md.includes('Exported from Recharge on 2026-12-11 · 2 notes'));
  assert.ok(md.indexOf('- First (a/first.md)') < md.indexOf('- Last (z/last.md)'), 'path order');
  assert.ok(md.includes('## First\n\n*Folder: a · Tags: #x #y*\n\n## Heading'), 'note headings go one level down');
  assert.ok(md.includes('```\n# not a heading\n```'), 'code blocks are left alone');
  assert.ok(md.includes('#hashtag'), 'a tag is not a heading');
  assert.ok(!md.includes('tags: [x]'), 'frontmatter dropped');
  assert.ok(!md.includes('\r'));
  assert.equal(buildExport('', [], '2026-01-01').split('\n')[0], '# Notebook');
  assert.equal(exportFileName('IGTAP Vault!', '2026-12-11'), 'igtap-vault-notes-2026-12-11.md');
  assert.equal(exportFileName('***', '2026-12-11'), 'notebook-notes-2026-12-11.md');
});

test('J8 tag cloud: top n tags A-Z, weighted 1-4 by use, even weight when all are equal', () => {
  const items = [
    { description: '#speed #hard #fun' }, { description: '#speed #hard' }, { description: '#speed #chill' }, { description: '#speed' },
  ];
  const cloud = tagCloud(items, 10);
  assert.deepEqual(cloud.map((t) => t.tag), ['chill', 'fun', 'hard', 'speed']);
  const w = Object.fromEntries(cloud.map((t) => [t.tag, t.weight]));
  assert.equal(w.speed, 4);
  assert.equal(w.hard, 2);
  assert.equal(w.chill, 1);
  assert.deepEqual(tagCloud(items, 1).map((t) => t.tag), ['speed']);
  assert.ok(tagCloud([{ description: '#a' }, { description: '#b' }], 5).every((t) => t.weight === 2));
  assert.deepEqual(tagCloud([], 5), []);
});

test('J9 select all shown: only selectable, not yet selected, no duplicates, in list order', () => {
  const items = [{ k: 'a', ok: true }, { k: 'b', ok: false }, { k: 'c', ok: true }, { k: 'a', ok: true }, { k: 'd', ok: true }];
  assert.deepEqual(selectableKeys(items, (i) => i.k, (i) => i.ok, new Set(['c'])), ['a', 'd']);
  assert.deepEqual(selectableKeys([], (i) => i.k, () => true, new Set()), []);
});

test('J10 author page: totals, per kind, installed, first and latest upload, case-insensitive author', () => {
  const all = [
    item({ id: '1', author: 'Ann', createdAt: '2025-05-01T00:00:00Z', status: 'installed' }),
    item({ id: '2', author: 'ann', createdAt: '2026-02-01T00:00:00Z', status: 'update' }),
    item({ id: '2', author: 'ann', createdAt: '2026-02-01T00:00:00Z' }),
    item({ kind: 'skins', id: '3', author: 'ANN ', createdAt: 'bad' }),
    item({ id: '4', author: 'bob' }),
  ];
  const p = authorProfile(all, 'ann');
  assert.equal(p.author, 'Ann');
  assert.equal(p.total, 3);
  assert.deepEqual(p.byKind, [{ kind: 'maps', count: 2 }, { kind: 'skins', count: 1 }]);
  assert.equal(p.installed, 2);
  assert.deepEqual([p.first, p.latest], ['2025-05-01', '2026-02-01']);
  const none = authorProfile(all, 'zed');
  assert.deepEqual(none, { author: 'zed', total: 0, byKind: [], installed: 0, first: '', latest: '' });
  assert.equal(authorProfile(all, '').total, 0);
});
