// #43: the Home "Updates available" strip labels each update the way statusOf decides it: by version for mods, by
// revision for everything else (an unrecorded revision counts as 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { updateLabel } = await ui('lib/library.js');
const ref = (version, revision) => ({ folder: 'x', version, revision, enabled: true, linked: true });

test('skins and backgrounds read as revisions, not "? -> version"', () => {
  assert.equal(updateLabel({ kind: 'skins', version: '1.0.0', revision: 1 }, ref(null, null)), 'Revision 1 → 1');
  assert.equal(updateLabel({ kind: 'backgrounds', version: '1.0.0', revision: 2 }, ref(null, 0)), 'Revision 0 → 2');
});

test('maps keep the revision label', () => {
  assert.equal(updateLabel({ kind: 'maps', revision: 3 }, ref(null, 2)), 'Revision 2 → 3');
});

test('mods show versions, or the revision when only the revision moved', () => {
  assert.equal(updateLabel({ kind: 'mods', version: '1.2.0', revision: 1 }, ref('1.1.0', 1)), '1.1.0 → 1.2.0');
  assert.equal(updateLabel({ kind: 'mods', version: '1.2.0', revision: 4 }, ref('1.2.0', 3)), 'Revision 3 → 4');
  assert.equal(updateLabel({ kind: 'mods', version: '1.2.0', revision: null }, ref(null, null)), '? → 1.2.0');
});
