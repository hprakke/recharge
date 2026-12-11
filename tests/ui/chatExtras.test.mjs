// Round 2 chat helpers (E1-E10, section E of .backlog/overnight-round2.md). DOM-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const x = await ui('social/chatExtras.js');
const { normalizeMessage, normalizeServer, normalizeFriend, normalizeMember } = await ui('social/model.js');

const memStore = (init = {}) => {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
};

test('E1 recent emoji: newest first, no repeats, capped, kept in the store', () => {
  const store = memStore();
  const r = new x.RecentEmojis(store);
  r.add('👍'); r.add(':pog:'); r.add('👍');
  assert.deepEqual(r.list(), ['👍', ':pog:']);
  for (let i = 0; i < 30; i++) r.add('e' + i);
  assert.equal(r.list().length, x.RECENT_EMOJI_MAX);
  assert.equal(r.list()[0], 'e29');
  assert.deepEqual(new x.RecentEmojis(store).list(), r.list());
  assert.deepEqual(new x.RecentEmojis(memStore({ [x.RECENT_EMOJI_KEY]: '{bad' })).list(), []);
  assert.deepEqual(new x.RecentEmojis(null).list(), []);
});

test('E2 a reply jump knows whether to scroll, load older history or give up', () => {
  assert.equal(x.replyTarget([10, 11, 12], 11, true), 'here');
  assert.equal(x.replyTarget([10, 11, 12], 4, true), 'older');
  assert.equal(x.replyTarget([10, 11, 12], 4, false), 'gone');
  assert.equal(x.replyTarget([10, 11, 12], 11.5, true), 'gone');
});

test('E3 fenced code blocks split out of the text, with an optional language', () => {
  assert.deepEqual(x.splitCodeBlocks('plain'), [{ kind: 'text', text: 'plain' }]);
  assert.deepEqual(x.splitCodeBlocks('look:\n```js\nlet a = 1;\n**not bold**\n```\nafter'), [
    { kind: 'text', text: 'look:' },
    { kind: 'code', text: 'let a = 1;\n**not bold**', lang: 'js' },
    { kind: 'text', text: 'after' },
  ]);
  assert.deepEqual(x.splitCodeBlocks('```inline code```'), [{ kind: 'code', text: 'inline code', lang: '' }]);
  assert.deepEqual(x.splitCodeBlocks('empty `````` fence'), [{ kind: 'text', text: 'empty `````` fence' }]);
  assert.deepEqual(x.splitCodeBlocks('unclosed ```js\nx'), [{ kind: 'text', text: 'unclosed ```js\nx' }]);
  // markup inside a block stays literal text: the renderer builds a text node from it
  assert.equal(x.splitCodeBlocks('```\n<img src=x onerror=alert(1)>\n```')[0].text, '<img src=x onerror=alert(1)>');
});

test('E4 hub item links from the Library Copy link are found', () => {
  const text = 'try https://codecade.co.za/recharge/#/item/maps/cliff-side_2. and https://codecade.co.za/recharge/#/item/skins/neon '
    + 'and again https://codecade.co.za/recharge/#/item/maps/cliff-side_2 plus https://evil.example/recharge/#/item/maps/x '
    + 'and https://codecade.co.za/recharge/#/item/weird/x';
  assert.deepEqual(x.findHubLinks(text).map((l) => [l.kind, l.id]), [['maps', 'cliff-side_2'], ['skins', 'neon']]);
  assert.equal(x.findHubLinks('nothing here').length, 0);
  const many = ['a', 'b', 'c', 'd'].map((id) => 'https://codecade.co.za/recharge/#/item/mods/' + id).join(' ');
  assert.equal(x.findHubLinks(many).length, 3);
});

test('E5 polls: normalise, validate, percentages and toggling your vote', () => {
  const poll = x.normalizePoll({ question: 'Best?', options: [{ text: 'A', votes: 3, voters: ['ann'] }, { text: 'B', votes: 1 }], total: 4, mine: 0 });
  assert.deepEqual(x.pollPercents(poll), [75, 25]);
  assert.equal(x.voteFor(poll, 0), -1);
  assert.equal(x.voteFor(poll, 1), 1);
  assert.equal(x.normalizePoll({ question: 'q', options: [{ text: 'only' }] }), null);
  assert.equal(x.normalizePoll({ question: 'q', options: [{ text: 'a' }, { text: 'b' }], mine: 7 }).mine, -1);
  assert.deepEqual(x.pollPercents(x.normalizePoll({ question: 'q', options: [{ text: 'a' }, { text: 'b' }] })), [0, 0]);
  assert.equal(x.validatePoll('q', ['a', ' ', 'b']), null);
  assert.match(x.validatePoll('', ['a', 'b']), /question/);
  assert.match(x.validatePoll('q', ['a']), /two/);
  assert.match(x.validatePoll('q', ['a', 'A']), /same/);
  assert.equal(x.voteCount(1), '1 vote');
  const m = normalizeMessage({ id: 5, text: '', poll: { question: 'Q', options: [{ text: 'a' }, { text: 'b' }], total: 0, mine: -1 } });
  assert.equal(m.poll.question, 'Q');
  assert.equal(normalizeMessage({ id: 6, text: 'x', poll: null }).poll, undefined);
});

test('E6 events: normalise, order, when-labels, local time input and validation', () => {
  const now = new Date(2026, 11, 11, 12, 0).getTime();
  const evs = x.normalizeEvents([{ id: 'b', title: 'Later', start: now + 3 * 86400000 }, { id: 'a', title: 'Soon', start: now + 3600000, mine: 'going', going: ['ann'] }, { id: '', title: 'bad', start: 1 }]);
  assert.deepEqual(evs.map((e) => e.id), ['a', 'b']);
  assert.equal(evs[0].mine, 'going');
  assert.equal(x.eventWhen(now - 1, now), 'Happening now');
  assert.equal(x.eventWhen(new Date(2026, 11, 11, 18, 5).getTime(), now), 'Today 18:05');
  assert.equal(x.eventWhen(new Date(2026, 11, 12, 9, 30).getTime(), now), 'Tomorrow 09:30');
  assert.equal(x.eventWhen(new Date(2026, 11, 19, 20, 0).getTime(), now), 'Sat 19 Dec 20:00');
  assert.equal(x.parseLocalDateTime('2026-12-13T18:30'), new Date(2026, 11, 13, 18, 30).getTime());
  assert.equal(x.parseLocalDateTime('2026-02-31T10:00'), 0);
  assert.equal(x.parseLocalDateTime('soon'), 0);
  assert.equal(x.validateEvent('Race', now + 1000, now), null);
  assert.match(x.validateEvent(' ', now + 1000, now), /title/);
  assert.match(x.validateEvent('Race', 0, now), /date/);
  assert.match(x.validateEvent('Race', now - 3600000, now), /passed/);
  const server = normalizeServer({ id: 's', name: 'S', events: [{ id: 'e', title: 'T', start: now }] });
  assert.equal(server.events.length, 1);
});

test('E7 private notes are per user, case-insensitive, trimmed and removable', () => {
  const store = memStore();
  const n = new x.Notes(store);
  n.set('Ann', '  owes me a race ');
  assert.equal(n.get('ann'), 'owes me a race');
  assert.equal(new x.Notes(store).get('ANN'), 'owes me a race');
  n.set('ann', '   ');
  assert.equal(n.get('Ann'), '');
  n.set('bob', 'x'.repeat(5000));
  assert.equal(n.get('bob').length, x.NOTE_MAX);
  assert.equal(new x.Notes(memStore({ [x.NOTES_KEY]: '[1,2]' })).get('0'), '');
});

test('E9 custom status shows until it runs out, on friends and members', () => {
  assert.equal(x.liveStatus('Racing', 0, 5), 'Racing');
  assert.equal(x.liveStatus('Racing', 10, 5), 'Racing');
  assert.equal(x.liveStatus('Racing', 10, 10), '');
  assert.equal(x.liveStatus('', 0, 0), '');
  assert.equal(normalizeFriend({ username: 'a', status: 'Busy', statusUntil: 9 }).status, 'Busy');
  assert.equal(normalizeFriend({ username: 'a', status: 'Busy', statusUntil: 9 }).statusUntil, 9);
  assert.equal(normalizeMember({ username: 'a', status: 'AFK' }).status, 'AFK');
  assert.equal(normalizeMember({ username: 'a' }).status, '');
});

test('E10 folded categories are remembered per server', () => {
  const store = memStore();
  const f = new x.FoldedCategories(store);
  assert.equal(f.toggle('s1:cat:all'), true);
  assert.equal(new x.FoldedCategories(store).has('s1:cat:all'), true);
  assert.equal(new x.FoldedCategories(store).has('s2:cat:all'), false);
  assert.equal(f.toggle('s1:cat:all'), false);
  assert.equal(new x.FoldedCategories(store).has('s1:cat:all'), false);
});
