// Overnight G4 (settings search), G5 (preference backup), G7 (compact sidebar), G8 (toast history).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBackupKey, makeBackup, queryWords, readBackup, rowMatches } from '../../next/src/Recharge.App/ui/settings/prefsTools.js';
import { parseDisplay } from '../../next/src/Recharge.App/ui/settings/display.js';
import { recordToast } from '../../next/src/Recharge.App/ui/components/toast.js';

test('G4.1 every query word must appear, any order, any case', () => {
  assert.ok(rowMatches('Interface scale Makes everything bigger', queryWords('BIGGER scale')));
  assert.ok(!rowMatches('Interface scale', queryWords('scale font')));
  assert.ok(rowMatches('anything', queryWords('   ')));
});

test('G5.1 backups keep Recharge keys and never credentials', () => {
  assert.ok(isBackupKey('recharge.display'));
  assert.ok(isBackupKey('recharge:library:favourites'));
  assert.ok(!isBackupKey('recharge.session.token'));
  assert.ok(!isBackupKey('recharge.authCookie'));
  assert.ok(!isBackupKey('other.thing'));
  const b = makeBackup([['recharge.display', '{"accent":"blue"}'], ['recharge.token', 'x'], ['foo', 'y']], new Date('2026-12-11T00:00:00Z'));
  assert.deepEqual(b.values, { 'recharge.display': '{"accent":"blue"}' });
  assert.equal(b.savedAt, '2026-12-11T00:00:00.000Z');
});

test('G5.2 reading a backup: round trip, junk refused, credentials dropped', () => {
  const b = makeBackup([['recharge.nav.anim', '0']]);
  assert.deepEqual(readBackup(JSON.stringify(b)), { entries: [['recharge.nav.anim', '0']] });
  assert.ok('error' in readBackup('nope'));
  assert.ok('error' in readBackup('{"app":"other"}'));
  const sneaky = { app: 'recharge', kind: 'preferences', version: 1, savedAt: '', values: { 'recharge.token': 'x' } };
  assert.ok('error' in readBackup(JSON.stringify(sneaky)));
});

test('G7.1 compact sidebar flag parses with a false default', () => {
  assert.equal(parseDisplay(null).compactNav, false);
  assert.equal(parseDisplay('{"compactNav":true}').compactNav, true);
});

test('G8.1 toast history keeps the newest first and caps its length', () => {
  const list = [];
  for (let i = 0; i < 5; i++) recordToast(list, { text: 't' + i, kind: 'info', at: i }, 3);
  assert.deepEqual(list.map((t) => t.text), ['t4', 't3', 't2']);
});
