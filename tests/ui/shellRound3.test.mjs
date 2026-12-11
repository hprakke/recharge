// Round 3 N2-N6: palette recents, menu keys, zoom keys, bug report text, generated shortcut rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bugReportText, menuStep, MORE_SHORTCUTS, parseRecent, pushRecent, shortcutRows, stepScale, withRecent, zoomDir,
} from '../../next/src/Recharge.App/ui/shellRound3.js';

test('N2.1 recents: newest first, no duplicates, capped at 5', () => {
  let ids = [];
  for (const id of ['a', 'b', 'c', 'a', 'd', 'e', 'f']) ids = pushRecent(ids, id);
  assert.deepEqual(ids, ['f', 'e', 'd', 'a', 'c']);
});

test('N2.2 stored recents: malformed or non-string values are dropped', () => {
  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent('{nope'), []);
  assert.deepEqual(parseRecent('{"a":1}'), []);
  assert.deepEqual(parseRecent('["x", 3, "y"]'), ['x', 'y']);
});

test('N2.3 withRecent puts copies in a Recent group first and skips unknown ids', () => {
  const cmds = [{ id: 'home', group: 'Go to' }, { id: 'tour', group: 'Help' }];
  const out = withRecent(cmds, ['tour', 'gone']);
  assert.deepEqual(out.map((c) => c.id + ':' + c.group), ['tour:Recent', 'home:Go to', 'tour:Help']);
  assert.equal(cmds[1].group, 'Help', 'originals untouched');
});

test('N3.1 menu keys wrap and ignore other keys', () => {
  assert.equal(menuStep(0, 4, 'ArrowDown'), 1);
  assert.equal(menuStep(3, 4, 'ArrowDown'), 0);
  assert.equal(menuStep(0, 4, 'ArrowUp'), 3);
  assert.equal(menuStep(-1, 4, 'ArrowDown'), 0, 'nothing focused: first item');
  assert.equal(menuStep(2, 4, 'Home'), 0);
  assert.equal(menuStep(0, 4, 'End'), 3);
  assert.equal(menuStep(0, 4, 'a'), -1);
  assert.equal(menuStep(0, 0, 'ArrowDown'), -1);
});

test('N4.1 zoom steps through the display scales and stops at the ends', () => {
  assert.equal(stepScale(100, 1), 110);
  assert.equal(stepScale(110, 1), 125);
  assert.equal(stepScale(125, 1), 125);
  assert.equal(stepScale(100, -1), 90);
  assert.equal(stepScale(90, -1), 90);
  assert.equal(stepScale(125, 0), 100);
});

test('N4.2 zoom keys need Ctrl (or Cmd) and no Alt', () => {
  assert.equal(zoomDir({ ctrlKey: true, key: '=' }), 1);
  assert.equal(zoomDir({ ctrlKey: true, key: '+' }), 1);
  assert.equal(zoomDir({ ctrlKey: true, key: '-' }), -1);
  assert.equal(zoomDir({ ctrlKey: false, metaKey: true, key: '0' }), 0);
  assert.equal(zoomDir({ ctrlKey: false, key: '=' }), null);
  assert.equal(zoomDir({ ctrlKey: true, altKey: true, key: '=' }), null);
  assert.equal(zoomDir({ ctrlKey: true, key: 'p' }), null);
});

test('N5.1 bug report: sections in order, blanks marked, diagnostics fenced', () => {
  const text = bugReportText({ what: 'Library froze', steps: '', expected: ' It loads ' }, 'Recharge 1.2.3\n');
  const order = ['## What happened', '## Steps to make it happen', '## What I expected', '## Diagnostics'].map((s) => text.indexOf(s));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])));
  assert.match(text, /Library froze/);
  assert.match(text, /Steps to make it happen\n\(not filled in\)/);
  assert.match(text, /What I expected\nIt loads\n/);
  assert.match(text, /```\nRecharge 1\.2\.3\n```/);
});

test('N6.1 shortcut rows add hinted commands once and keep the fixed ones', () => {
  const base = [{ keys: '?', what: 'Sheet', where: 'Anywhere' }];
  const rows = shortcutRows(base, [{ label: 'Keyboard shortcuts', hint: '?' }, { label: 'Palette', hint: 'Ctrl+P' }, { label: 'No key' }]);
  assert.deepEqual(rows.map((r) => r.keys), ['?', 'Ctrl+P']);
  assert.ok(MORE_SHORTCUTS.some((s) => s.keys.startsWith('Ctrl+=')));
  assert.ok(MORE_SHORTCUTS.every((s) => s.keys && s.what && s.where));
});
