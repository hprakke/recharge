import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installedCounts, SUMMARY_GROUPS } from '../../next/src/Recharge.App/ui/lib/library.js';

test('40.1 summary groups follow the Library tabs', () => {
  assert.deepEqual([...SUMMARY_GROUPS], ['maps', 'mods', 'skins', 'backgrounds']);
});

test('40.2 counts per group; playlists count as backgrounds; games ignored', () => {
  const mine = [{ kind: 'maps' }, { kind: 'maps' }, { kind: 'mods' }, { kind: 'playlists' }, { kind: 'backgrounds' }, { kind: 'games' }];
  assert.deepEqual(installedCounts(mine), { maps: 2, mods: 1, skins: 0, backgrounds: 2 });
});

test('40.3 nothing installed is all zero', () => {
  assert.deepEqual(installedCounts([]), { maps: 0, mods: 0, skins: 0, backgrounds: 0 });
});
