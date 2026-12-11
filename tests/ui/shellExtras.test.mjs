// Round 2 H1, H3, H5, H6, H7: tour, diagnostics report, UI sounds, window title, bell filter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clickTone, diagnosticsReport, titleWithCount, tourDue, TOUR } from '../../next/src/Recharge.App/ui/shellExtras.js';
import { filterBell } from '../../next/src/Recharge.App/ui/account/notifications.js';

test('H6.1 title gets an unread prefix, replaced not stacked, capped at 99+', () => {
  assert.equal(titleWithCount('Library · Recharge', 0), 'Library · Recharge');
  assert.equal(titleWithCount('Library · Recharge', 3), '(3) Library · Recharge');
  assert.equal(titleWithCount('(3) Library · Recharge', 5), '(5) Library · Recharge');
  assert.equal(titleWithCount('(5) Library · Recharge', 0), 'Library · Recharge');
  assert.equal(titleWithCount('Home · Recharge', 250), '(99+) Home · Recharge');
  assert.equal(titleWithCount('(99+) Home · Recharge', 1), '(1) Home · Recharge');
});

test('H1.1 tour shows until done, and every step names a target and text', () => {
  assert.equal(tourDue(null), true);
  assert.equal(tourDue('1'), false);
  assert.ok(TOUR.length >= 4);
  for (const s of TOUR) assert.ok(s.selector && s.title && s.text);
});

test('H3.1 diagnostics report: versions, loader, only the last game folder, recent errors capped', () => {
  const text = diagnosticsReport({
    app: { version: '0.2.0', dotnet: '10.0.1', engine: 'WebView2 140' },
    game: 'C:\\Users\\someone\\Steam\\steamapps\\common\\IGTAP\\',
    loader: { state: 'Installed', detail: 'ok' }, channel: 'beta',
    userAgent: 'UA', screen: '1280×800 @1x',
    errors: Array.from({ length: 15 }, (_, i) => 'err' + i),
  }, new Date('2026-12-11T00:00:00Z'));
  assert.match(text, /App: 0\.2\.0 \(beta\)/);
  assert.match(text, /Game: found \(…\/IGTAP\)/);
  assert.ok(!text.includes('someone'), 'no user folder names');
  assert.match(text, /Loader: Installed — ok/);
  assert.ok(!text.includes('err4') && text.includes('err5') && text.includes('err14'), 'last 10 errors only');
  assert.match(diagnosticsReport({}), /Game: not found/);
});

test('H5.1 click tones differ per control and stay short', () => {
  const p = clickTone('primary'), t = clickTone('tab'), x = clickTone('plain');
  assert.ok(p.freq > t.freq && t.freq > x.freq);
  for (const tone of [p, t, x]) assert.ok(tone.ms > 0 && tone.ms <= 60);
});

test('H7.1 bell filter', () => {
  const alerts = ['a1'];
  const items = [{ id: 1, read: true }, { id: 2, read: false }];
  assert.deepEqual(filterBell('all', alerts, items), { alerts, items });
  assert.deepEqual(filterBell('messages', alerts, items), { alerts, items: [] });
  assert.deepEqual(filterBell('hub', alerts, items), { alerts: [], items });
  assert.deepEqual(filterBell('unread', alerts, items).items.map((n) => n.id), [2]);
});
