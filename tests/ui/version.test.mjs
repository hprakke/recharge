import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { parseVersion, compareVersions } = await ui('lib/version.js');

test('parseVersion accepts 1-4 numeric parts and one prerelease tag', () => {
  assert.deepEqual(parseVersion('0.1.12').parts, [0, 1, 12]);
  assert.equal(parseVersion('4.0.4-beta.16').pre, 'beta.16');
});

test('parseVersion rejects malformed versions', () => {
  for (const bad of ['', '1..2', '01.2', '1.2.3.4.5', '1.2-', '-beta', 'v1.2', '1.2-a-b', null]) {
    assert.equal(parseVersion(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('compareVersions orders numerically, release above prerelease', () => {
  assert.ok(compareVersions('0.1.12', '0.1.2') > 0);   // numeric, not string, comparison
  assert.ok(compareVersions('1.0', '1.0-beta') > 0);
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
});
