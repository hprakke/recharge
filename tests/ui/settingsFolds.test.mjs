import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOLD_KEYS, parseOpen, openFor, toggleOpen } from '../../next/src/Recharge.App/ui/settings/folds.js';

test('16.1 every old settings tab is a fold, in the old order', () => {
  assert.deepEqual([...FOLD_KEYS], ['game', 'appearance', 'updates', 'account', 'profile', 'about']);
});

test('16.2 nothing stored opens Game only', () => {
  assert.deepEqual(parseOpen(null), ['game']);
  assert.deepEqual(parseOpen('not json'), ['game']);
  assert.deepEqual(parseOpen('{"a":1}'), ['game']);
});

test('16.3 stored set is kept, unknown keys and duplicates dropped', () => {
  assert.deepEqual(parseOpen('["about","bogus","about","updates"]'), ['about', 'updates']);
  assert.deepEqual(parseOpen('[]'), []);
});

test('16.4 an old ?section= link opens that fold and focuses it, in page order', () => {
  assert.deepEqual(openFor(['about'], 'appearance'), { open: ['appearance', 'about'], focus: 'appearance' });
  assert.deepEqual(openFor(['game'], 'game'), { open: ['game'], focus: 'game' });
  assert.deepEqual(openFor(['game'], 'nope'), { open: ['game'], focus: null });
  assert.deepEqual(openFor(['game'], undefined), { open: ['game'], focus: null });
});

test('16.5 toggling adds/removes once and keeps page order', () => {
  assert.deepEqual(toggleOpen(['about'], 'game', true), ['game', 'about']);
  assert.deepEqual(toggleOpen(['game', 'about'], 'game', true), ['game', 'about']);
  assert.deepEqual(toggleOpen(['game', 'about'], 'game', false), ['about']);
});
