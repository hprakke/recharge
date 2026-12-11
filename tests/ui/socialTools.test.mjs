// Social chat helpers (S1, S3, S7, S9, S11, S12, S13, S16, S18, S19, V1, V4) and forum helpers (S14, S15). DOM-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const t = await ui('social/chatTools.js');
const { withRetry } = await ui('social/api.js').catch(() => ({ withRetry: null }));
const { normalizeServer, normalizeChannel } = await ui('social/model.js');
const { sortThreadRows } = await ui('community/format.js');
const draft = await ui('community/draft.js');

const msg = (id, from, text, extra = {}) => ({ id, convId: 'ch:x', from, to: '', text, card: null, ts: id * 1000, cid: '', replyTo: null, ...extra });

test('S1 search matches every word, ignores case, skips deleted, newest first', () => {
  const list = [msg(1, 'ann', 'The speedrun ROUTE'), msg(2, 'bob', 'nothing'), msg(3, 'bob', 'route for speedrun'), msg(4, 'ann', 'speedrun route', { deletedAt: 9 })];
  assert.deepEqual(t.searchThread(list, 'route Speedrun').map((m) => m.id), [3, 1]);
  assert.deepEqual(t.searchThread(list, '   '), []);
  assert.deepEqual(t.mergeHits([msg(3, 'a', 'x')], [msg(5, 'a', 'y'), msg(3, 'a', 'x')]).map((m) => m.id), [5, 3]);
  assert.ok(t.hitSnippet('a'.repeat(200) + ' needle ' + 'b'.repeat(200), 'needle', 60).includes('needle'));
});

test('S3 reaction tooltip names who reacted', () => {
  assert.equal(t.reactionTooltip('👍', ['ann'], 'me'), 'ann reacted with 👍');
  assert.equal(t.reactionTooltip('👍', ['me', 'ann', 'bob'], 'Me', (k) => k.toUpperCase()), 'You, ANN and BOB reacted with 👍');
  const many = Array.from({ length: 13 }, (_, i) => 'u' + i);
  assert.match(t.reactionTooltip('🔥', many, 'me'), /and 3 more reacted with 🔥$/);
});

test('S7 typing text for one, two, three and several typers', () => {
  assert.equal(t.typingText([]), '');
  assert.equal(t.typingText(['A']), 'A is typing…');
  assert.equal(t.typingText(['A', 'B']), 'A and B are typing…');
  assert.equal(t.typingText(['A', 'B', 'C']), 'A, B and C are typing…');
  assert.equal(t.typingText(['A', 'B', 'C', 'D']), 'Several people are typing…');
});

test('S7 typing tracker expires names, drops them on message, never lists me', () => {
  const tr = new t.TypingTracker();
  tr.ping('c', 'Ann', 0); tr.ping('c', 'Bob', 100); tr.ping('c', 'Me', 100);
  assert.deepEqual(tr.names('c', 'me', 200), ['Ann', 'Bob']);
  tr.stop('c', 'ann');
  assert.deepEqual(tr.names('c', 'me', 200), ['Bob']);
  assert.deepEqual(tr.names('c', 'me', 100 + t.TYPING_TTL_MS), []);
  assert.equal(t.shouldPingTyping('hi', 0, t.TYPING_PING_MS), true);
  assert.equal(t.shouldPingTyping('hi', 1000, 1000 + t.TYPING_PING_MS - 1), false);
  assert.equal(t.shouldPingTyping('  ', 0, 99999), false);
});

test('S9 first unread and whether it is past the loaded history', () => {
  const list = [msg(5, 'me', 'a'), msg(6, 'ann', 'b'), msg(7, 'ann', 'c')];
  assert.equal(t.firstUnreadId(list, 5, 'Me'), 6);
  assert.equal(t.firstUnreadId(list, 7, 'me'), 0);
  assert.equal(t.unreadBeyondLoaded(list, 2, true), true);
  assert.equal(t.unreadBeyondLoaded(list, 4, true), false);
  assert.equal(t.unreadBeyondLoaded(list, 2, false), false);
});

test('S11 relative stamps and the full date on hover; S19 edited title', () => {
  const now = new Date(2026, 11, 11, 15, 0, 0).getTime();
  assert.equal(t.relativeStamp(now - 10000, now), 'just now');
  assert.equal(t.relativeStamp(now - 5 * 60000, now), '5 min ago');
  assert.equal(t.relativeStamp(new Date(2026, 11, 11, 9, 7).getTime(), now), '09:07');
  assert.equal(t.relativeStamp(new Date(2026, 11, 10, 9, 7).getTime(), now), 'Yesterday 09:07');
  assert.equal(t.relativeStamp(new Date(2026, 10, 3, 9, 7).getTime(), now), '3 Nov 09:07');
  assert.equal(t.relativeStamp(new Date(2025, 10, 3, 9, 7).getTime(), now), '3 Nov 2025 09:07');
  assert.equal(t.fullDate(new Date(2026, 11, 11, 15, 4, 9).getTime()), 'Friday 11 December 2026, 15:04:09');
  assert.match(t.editedTitle(now), /^Edited Friday 11 December 2026/);
  assert.equal(t.editedTitle(0), '');
});

test('S12 mutes persist through the store and leave the badge count', () => {
  const data = new Map();
  const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const a = new t.Mutes(store);
  a.set('dm:a|b', true); a.set('g:1', true); a.set('g:1', false);
  const b = new t.Mutes(store);
  assert.equal(b.has('dm:a|b'), true);
  assert.equal(b.has('g:1'), false);
  assert.equal(t.unmutedUnread([{ id: 'dm:a|b', unread: 4 }, { id: 'g:2', unread: 2 }], (id) => b.has(id)), 2);
  const broken = new t.Mutes({ getItem: () => '{not json', setItem: () => { throw new Error('full'); } });
  broken.set('x', true);   // a damaged/full store never throws
  assert.equal(broken.has('x'), true);
});

test('S13 / V9 invite labels and pasted codes', () => {
  const now = 1_000_000;
  assert.equal(t.inviteSummary({ code: 'abcdefgh', uses: 3, maxUses: 10, expires: now + 5 * 3600 * 1000 }, now), '3 of 10 uses · expires in 5 h');
  assert.equal(t.inviteSummary({ code: 'abcdefgh', uses: 1, maxUses: 0, expires: 0 }, now), '1 use · never expires');
  assert.equal(t.parseInviteCode('join us: ABCDEF23'), 'abcdef23');
  assert.equal(t.parseInviteCode('abcdefg1'), '');   // 1 is not in the code alphabet
  assert.ok(t.INVITE_EXPIRY_CHOICES.some((c) => c.value === 0));
  assert.equal(t.durationLabel(30), '30 s');
  assert.equal(t.durationLabel(300), '5 min');
  assert.equal(t.durationLabel(21600), '6 h');
});

test('S16 friends sort and online filter', () => {
  const f = (username, state, since) => ({ username, state, since, detail: '', join: '' });
  const list = [f('cid', 'offline', 3), f('Ann', 'online', 1), f('bob', 'game', 2)];
  assert.deepEqual(t.sortFriends(list, 'status').map((x) => x.username), ['Ann', 'bob', 'cid']);
  assert.deepEqual(t.sortFriends(list, 'name').map((x) => x.username), ['Ann', 'bob', 'cid']);
  assert.deepEqual(t.sortFriends(list, 'recent').map((x) => x.username), ['cid', 'bob', 'Ann']);
  assert.deepEqual(t.sortFriends(list, 'recent', true).map((x) => x.username), ['bob', 'Ann']);
  assert.equal(list[0].username, 'cid');   // the input is not reordered
});

test('S18 log filter and S5 word list parsing', () => {
  const log = [{ action: 'warn' }, { action: 'ban' }, { action: 'warn' }];
  assert.equal(t.filterModLog(log, 'warn').length, 2);
  assert.equal(t.filterModLog(log, '').length, 3);
  assert.deepEqual(t.parseFilterWords(' Darn,heck it\n\ndarn '), ['darn', 'heck it']);
});

test('V1 retry-after text', () => {
  assert.ok(withRetry, 'api.js exports withRetry');
  assert.equal(withRetry('Slow mode is on.', 3.2), 'Slow mode is on. (try again in 4 s)');
  assert.equal(withRetry('Wait (try again in 5 s)', 5), 'Wait (try again in 5 s)');
  assert.equal(withRetry('Nope.', 0), 'Nope.');
});

test('V4 / S2 / S4 / S20 / V8 server and channel fields read safely', () => {
  const s = normalizeServer({ id: 'sv:1', name: 'A', members: [{ username: 'x' }, { username: 'y' }], memberCount: 2,
    filter: { words: ['darn'], mode: 'mask' }, warnings: [{ reason: 'be nice', ts: 5 }] });
  assert.equal(s.memberCount, 2);
  assert.deepEqual(s.filter, { words: ['darn'], mode: 'mask' });
  assert.equal(s.warnings[0].reason, 'be nice');
  const old = normalizeServer({ id: 'sv:2', name: 'B', members: [{ username: 'x' }] });
  assert.equal(old.memberCount, 1);
  assert.equal(old.filter, null);
  const ch = normalizeChannel({ id: 'ch:1', name: 'news', slowMode: 30, announce: true, pins: [4, 'x', 7] });
  assert.equal(ch.slowMode, 30);
  assert.equal(ch.announce, true);
  assert.deepEqual(ch.pins, [4, 7]);
  assert.deepEqual(Object.keys(normalizeChannel({ id: 'ch:2', name: 'general' })).sort(), ['categoryId', 'id', 'name', 'position', 'topic']);
  assert.equal(t.memberCountLabel(1), '1 member');
});

test('S14 thread sort: pinned first, then newest / most replies / last activity', () => {
  const row = (id, pinned, createdAt, lastActivity, replyCount) => ({ id, pinned, createdAt, lastActivity, replyCount });
  const rows = [row(1, false, '2026-01-01', '2026-03-01', 9), row(2, false, '2026-02-01', '2026-02-02', 1), row(3, true, '2025-01-01', '2025-01-01', 0)];
  assert.deepEqual(sortThreadRows(rows, 'new').map((r) => r.id), [3, 2, 1]);
  assert.deepEqual(sortThreadRows(rows, 'replies').map((r) => r.id), [3, 1, 2]);
  assert.deepEqual(sortThreadRows(rows, 'active').map((r) => r.id), [3, 1, 2]);
});

test('S15 new-thread draft saves, restores, clears and expires', () => {
  const data = new Map();
  const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  assert.equal(draft.loadDraft(store), null);
  draft.saveDraft({ title: 'Bug', body: 'It broke', category: 'bugs' }, store, 1000);
  assert.deepEqual(draft.loadDraft(store, 2000), { title: 'Bug', body: 'It broke', category: 'bugs', saved: 1000 });
  draft.saveDraft({ title: ' ', body: '', category: 'bugs' }, store, 3000);   // emptied: the draft goes
  assert.equal(draft.loadDraft(store, 3000), null);
  draft.saveDraft({ title: 'Old', body: '', category: '' }, store, 0);
  assert.equal(draft.loadDraft(store, draft.DRAFT_MAX_AGE_MS + 1), null);
  data.set(draft.DRAFT_KEY, '{broken');
  assert.equal(draft.loadDraft(store), null);
});
