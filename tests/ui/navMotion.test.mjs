// #31 animated navigation: entry motion follows the sidebar order; fixed-layer routes don't slide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enterMotion } from '../../next/src/Recharge.App/ui/navMotion.js';
import { parseRoute } from '../../next/src/Recharge.App/ui/router.js';

const r = (hash) => parseRoute(hash);

test('31.1 first load does not animate', () => {
  assert.equal(enterMotion(null, r('#/home')), 'none');
});

test('31.2 moving down the sidebar slides up, moving back slides down', () => {
  assert.equal(enterMotion(r('#/home'), r('#/community')), 'up');
  assert.equal(enterMotion(r('#/settings'), r('#/library')), 'down');
});

test('31.3 tabs within one section fade; the same route does not animate', () => {
  assert.equal(enterMotion(r('#/community/forum'), r('#/community/players')), 'fade');
  assert.equal(enterMotion(r('#/library'), r('#/library?kind=mods')), 'none');
});

test('31.4 side panels fade and the Amplifier never moves (fixed layers)', () => {
  assert.equal(enterMotion(r('#/library'), r('#/library/item/maps/demo')), 'fade');
  assert.equal(enterMotion(r('#/library/item/maps/demo'), r('#/home')), 'fade');
  assert.equal(enterMotion(r('#/home'), r('#/amp/new')), 'none');
  assert.equal(enterMotion(r('#/amp/new'), r('#/settings')), 'none');
});

test('31.5 unknown pages fade', () => {
  assert.equal(enterMotion(r('#/home'), r('#/nope')), 'fade');
});
