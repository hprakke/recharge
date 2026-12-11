// Overnight G3: command palette ranking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankCommands, scoreCommand } from '../../next/src/Recharge.App/ui/components/palette.js';

const cmds = [
  { label: 'Home', group: 'Go to', keywords: 'start dashboard' },
  { label: 'Library', group: 'Go to', keywords: 'installed content' },
  { label: 'Amplifier: new map', group: 'Go to', keywords: 'editor create map' },
  { label: 'Maps', group: 'Library', keywords: 'levels courses' },
  { label: 'Messages', group: 'Go to', keywords: 'dm chat' },
  { label: 'Toggle sidebar', group: 'Actions', keywords: 'collapse expand' },
];
const labels = (q) => rankCommands(cmds, q).map((c) => c.label);

test('G3.1 empty query lists everything in order', () => {
  assert.deepEqual(labels(''), cmds.map((c) => c.label));
});

test('G3.2 prefix beats substring beats scattered letters', () => {
  assert.equal(labels('ma')[0], 'Maps');
  assert.ok(labels('ma').includes('Amplifier: new map'));
  assert.equal(labels('tsb')[0], 'Toggle sidebar');
});

test('G3.3 keywords find commands', () => {
  assert.equal(labels('editor')[0], 'Amplifier: new map');
  assert.equal(labels('dm')[0], 'Messages');
});

test('G3.4 no match scores zero and is dropped', () => {
  assert.equal(scoreCommand(cmds[0], 'zzz'), 0);
  assert.deepEqual(labels('qqq'), []);
});
