import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { parseRoute, buildRoute, parseQuery } = await ui('router.js');

test('empty and root hashes go home', () => {
  for (const hash of ['', '#', '#/', '#/home']) assert.equal(parseRoute(hash).page, 'home', hash);
});

test('library item route opens the panel on the item\'s own kind', () => {
  const r = parseRoute('#/library/item/skins/abc');
  assert.equal(r.name, 'library-item');
  assert.equal(r.isPanel, true);
  assert.deepEqual(r.params, { kind: 'skins', id: 'abc' });
  assert.equal(r.query.kind, 'skins');
});

test('legacy top-level links land on the library with that kind', () => {
  assert.equal(parseRoute('#/skins').query.kind, 'skins');
  assert.equal(parseRoute('#/amplifier').query.kind, 'maps');
});

test('unknown routes are not-found', () => {
  assert.equal(parseRoute('#/nope').page, 'not-found');
});

test('query strings round-trip', () => {
  assert.deepEqual(parseQuery('kind=maps&sort=new'), { kind: 'maps', sort: 'new' });
  assert.equal(parseRoute(buildRoute('/library', { kind: 'mods' })).query.kind, 'mods');
});
