import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewChecks, verdict, queueOrder, filterQueue, suggestedReasons, addReason, REASON_TEMPLATES } from '../../next/src/Recharge.App/ui/account/reviewChecks.js';

const base = { id: 'a', kind: 'mods', name: 'M', version: '1.0', uploader: 'u', description: 'A mod that adds a nice feature to the game.', sourceUrl: 'https://github.com/u/m', updateOf: null, files: ['M.dll'], fileSize: 1000, createdAt: '2026-12-01T00:00:00Z' };
const sub = (o) => ({ ...base, ...o });

test('26.1 a complete mod passes every check', () => {
  assert.equal(verdict(reviewChecks(base)), 'ok');
});

test('26.2 mods without source or with runnable files fail', () => {
  assert.equal(verdict(reviewChecks(sub({ sourceUrl: null }))), 'fail');
  const c = reviewChecks(sub({ files: ['M.dll', 'setup.exe', 'run.ps1'] }));
  assert.equal(verdict(c), 'fail');
  assert.match(c.find((x) => x.id === 'files').text, /setup\.exe, run\.ps1/);
});

test('26.3 softer issues only warn; a skin without source is fine-ish', () => {
  assert.equal(verdict(reviewChecks(sub({ description: '' }))), 'warn');
  assert.equal(verdict(reviewChecks(sub({ files: ['readme.txt'] }))), 'warn');
  assert.equal(verdict(reviewChecks(sub({ fileSize: 60 * 1024 * 1024 }))), 'warn');
  assert.equal(verdict(reviewChecks(sub({ kind: 'skins', sourceUrl: null, files: ['s.png'] }))), 'warn');
});

test('26.4 queue is oldest first and filters', () => {
  const items = [sub({ id: 'n', createdAt: '2026-12-05T00:00:00Z' }), sub({ id: 'o', createdAt: '2026-11-01T00:00:00Z', updateOf: 'x' }), sub({ id: 'q', createdAt: '', sourceUrl: null })];
  assert.deepEqual(queueOrder(items).map((s) => s.id), ['o', 'n', 'q']);
  assert.deepEqual(filterQueue(items, 'updates').map((s) => s.id), ['o']);
  assert.deepEqual(filterQueue(items, 'new').map((s) => s.id), ['n', 'q']);
  assert.deepEqual(filterQueue(items, 'flagged').map((s) => s.id), ['q']);
  assert.deepEqual(filterQueue([...items, sub({ id: 'k', kind: 'skins' })], 'all', 'skins').map((s) => s.id), ['k']);
});

test('26.5 reason templates: matching ones first, added once', () => {
  assert.equal(suggestedReasons(sub({ sourceUrl: null }))[0], 'source');
  assert.equal(suggestedReasons(base).length, REASON_TEMPLATES.length);
  const once = addReason('', 'source');
  assert.equal(addReason(once, 'source'), once);
  assert.equal(addReason(once, 'broken').split('\n').length, 2);
  assert.equal(addReason('x', 'nope'), 'x');
});
