// Home overnight (H1-H8): greeting, tip of the day, hub stats, friends online, last played, time ago.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISMISSABLE_CARDS, greeting, hubStats, hubStatsLine, onlineFriends, parseLastPlayed, timeAgo, tipOfDay, TIPS,
} from '../../next/src/Recharge.App/ui/lib/library.js';

test('H1 greeting by time of day, with the name when signed in', () => {
  assert.equal(greeting(3), 'Up late');
  assert.equal(greeting(5, 'ann'), 'Good morning, ann');
  assert.equal(greeting(11.9), 'Good morning');
  assert.equal(greeting(12, null), 'Good afternoon');
  assert.equal(greeting(17), 'Good afternoon');
  assert.equal(greeting(18, 'bo'), 'Good evening, bo');
  assert.equal(greeting(23), 'Good evening');
  assert.equal(greeting(24), 'Up late'); // wraps
});

test('H5 tip of the day: same all day, changes the next day, offset steps on', () => {
  const morning = new Date(2026, 11, 11, 8);
  const night = new Date(2026, 11, 11, 23);
  const tomorrow = new Date(2026, 11, 12, 8);
  assert.equal(tipOfDay(morning), tipOfDay(night));
  assert.notEqual(tipOfDay(morning), tipOfDay(tomorrow));
  assert.equal(tipOfDay(morning, TIPS, 1), tipOfDay(tomorrow));
  assert.equal(tipOfDay(morning, []), '');
  assert.ok(TIPS.some((t) => t.includes('Ctrl+P')));
  assert.ok(TIPS.some((t) => /number keys/i.test(t)));
  assert.ok(TIPS.some((t) => /co-edit/i.test(t)));
});

test('H6 hub stats: built-in mods not counted, unloaded kinds left out', () => {
  const stats = hubStats({
    maps: [{ kind: 'maps', id: 'a' }, { kind: 'maps', id: 'b' }],
    mods: [{ kind: 'mods', id: 'x', modId: 'recharge.maps' }, { kind: 'mods', id: 'y', modId: 'cool.mod' }],
    skins: null,
  });
  assert.deepEqual(stats, { maps: 2, mods: 1, skins: null });
  assert.equal(hubStatsLine(stats), '2 maps · 1 mod');
  assert.equal(hubStatsLine({ maps: null, mods: null, skins: null }), '');
  assert.equal(hubStatsLine({ maps: 0, mods: 1, skins: 1 }), '0 maps · 1 mod · 1 skin');
});

test('H4 friends online: offline left out, joinable first, A-Z, capped', () => {
  const friends = [
    { username: 'zed', state: 'online' }, { username: 'amy', state: 'offline' }, { username: 'Bea', state: 'game' },
    { username: 'cal', state: 'lobby' }, { username: 'abe', state: 'online' }, { username: 'dee', state: 'editing' },
  ];
  assert.deepEqual(onlineFriends(friends, 10).map((f) => f.username), ['cal', 'dee', 'Bea', 'abe', 'zed']);
  assert.equal(onlineFriends(friends, 2).length, 2);
  assert.deepEqual(onlineFriends([], 5), []);
});

test('H2 last played record: valid maps only', () => {
  const ok = parseLastPlayed(JSON.stringify({ kind: 'maps', id: 'h1', folder: 'cliffs', name: 'Cliffs', at: 5 }));
  assert.deepEqual(ok, { kind: 'maps', id: 'h1', folder: 'cliffs', name: 'Cliffs', at: 5 });
  assert.equal(parseLastPlayed(null), null);
  assert.equal(parseLastPlayed('nope'), null);
  assert.equal(parseLastPlayed(JSON.stringify({ kind: 'mods', id: 'x', folder: 'f', name: 'n' })), null);
  assert.equal(parseLastPlayed(JSON.stringify({ kind: 'maps', id: 'x', folder: '', name: 'n' })), null);
  assert.equal(parseLastPlayed(JSON.stringify({ kind: 'maps', id: 'x', folder: 'f', name: '' })).name, 'f');
});

test('H2 time ago', () => {
  const now = 10 * 86_400_000;
  assert.equal(timeAgo(0, now), '');
  assert.equal(timeAgo(now - 10_000, now), 'just now');
  assert.equal(timeAgo(now - 60_000, now), '1 minute ago');
  assert.equal(timeAgo(now - 5 * 60_000, now), '5 minutes ago');
  assert.equal(timeAgo(now - 3 * 3_600_000, now), '3 hours ago');
  assert.equal(timeAgo(now - 86_400_000, now), '1 day ago');
  assert.equal(timeAgo(now + 60_000, now), 'just now'); // clock skew
});

test('H7 dismissible cards are the optional side cards', () => {
  assert.deepEqual([...DISMISSABLE_CARDS], ['quick', 'tip', 'friends', 'lastPlayed']);
});
