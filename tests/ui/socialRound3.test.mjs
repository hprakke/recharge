// Round 3 social / community (K6, K7, K8, K10; K1-K5 and K9 shipped in round 1). DOM-free helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const convo = await ui('social/convo.js');
const tools = await ui('social/chatTools.js');
const extras = await ui('social/chatExtras.js');
const { normalizeServer } = await ui('social/model.js');
const bm = await ui('community/bookmarks.js');
const { parseRoute } = await ui('router.js');

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

// ---- K10 drafts per conversation, kept on the device ----

test('K10 drafts survive a restart, per account, and empty text clears them', () => {
  const store = memStore();
  const a = new convo.Drafts(store);
  a.useAccount('Ann', 1000);
  a.set('dm:ann|bob', 'half a thought', 1000);
  a.set('ch:abc', 'channel words', 1000);
  const b = new convo.Drafts(store);            // the app restarted
  b.useAccount('ann', 2000);
  assert.equal(b.get('DM:ann|bob'), 'half a thought');
  assert.equal(b.get('ch:abc'), 'channel words');
  b.set('ch:abc', '', 2000);
  const c = new convo.Drafts(store);
  c.useAccount('ann', 3000);
  assert.equal(c.get('ch:abc'), '');
  c.useAccount('cid', 3000);                     // another account sees none of Ann's drafts
  assert.equal(c.get('dm:ann|bob'), '');
});

test('K10 drafts: memory-only without a store, old ones expire, the oldest drop past the cap, damage is ignored', () => {
  const mem = new convo.Drafts();
  mem.set('dm:a|b', 'x');
  assert.equal(mem.get('dm:a|b'), 'x');
  mem.useAccount('a');                           // text typed before sign-in is kept for that account
  assert.equal(mem.get('dm:a|b'), 'x');

  const store = memStore();
  const d = new convo.Drafts(store);
  d.useAccount('ann', 0);
  d.set('dm:old', 'old', 0);
  for (let i = 0; i < convo.DRAFTS_MAX + 5; i++) d.set('ch:' + i, 't' + i, 10 + i);
  assert.equal(d.get('dm:old'), '');             // pushed out by newer drafts
  assert.equal(d.get('ch:0'), '');
  assert.equal(d.get('ch:' + (convo.DRAFTS_MAX + 4)), 't' + (convo.DRAFTS_MAX + 4));
  const later = new convo.Drafts(store);
  later.useAccount('ann', convo.DRAFTS_MAX_AGE_MS + 1000);
  assert.equal(later.get('ch:50'), '');          // a month old: gone
  store.setItem(convo.DRAFTS_KEY + '.zed', '{not json');
  const z = new convo.Drafts(store);
  z.useAccount('zed');
  assert.equal(z.get('x'), '');
});

// ---- K8 friend groups ----

const fr = (username, state, since = 0) => ({ username, since, state, detail: '', join: '' });

test('K8 friends group into Playing, Online and Offline, each in the chosen order', () => {
  const list = [fr('zed', 'offline'), fr('amy', 'game'), fr('bob', 'online'), fr('cid', 'lobby'), fr('dan', 'editing'), fr('eve', 'offline')];
  const g = tools.groupFriends(list, 'name');
  assert.deepEqual(g.map((x) => x.key), ['playing', 'online', 'offline']);
  assert.deepEqual(g.map((x) => x.friends.map((f) => f.username)), [['amy', 'cid'], ['bob', 'dan'], ['eve', 'zed']]);
  assert.deepEqual(tools.groupFriends(list, 'name', true).map((x) => x.key), ['playing', 'online']);
  assert.deepEqual(tools.groupFriends([fr('a', 'offline')], 'status').map((x) => x.label), ['Offline']);
  assert.deepEqual(tools.groupFriends([], 'status'), []);
});

// ---- K6 forum bookmarks ----

test('K6 bookmarks toggle, list newest first, filter, and survive bad data', () => {
  const s = memStore();
  assert.deepEqual(bm.loadBookmarks(s), []);
  assert.equal(bm.toggleBookmark({ id: 5, title: 'Route help', category: 'help', author: 'ann' }, s, 100), true);
  assert.equal(bm.toggleBookmark({ id: 9, title: 'Skin bug', category: 'bug', author: 'bob' }, s, 200), true);
  assert.equal(bm.isBookmarked(5, s), true);
  assert.deepEqual(bm.loadBookmarks(s).map((b) => b.id), [9, 5]);
  assert.deepEqual(bm.filterBookmarks(bm.loadBookmarks(s), 'BOB').map((b) => b.id), [9]);
  assert.equal(bm.toggleBookmark({ id: 5, title: 'Route help', category: 'help', author: 'ann' }, s, 300), false);
  assert.deepEqual(bm.loadBookmarks(s).map((b) => b.id), [9]);
  for (let i = 1; i <= bm.MAX_BOOKMARKS + 3; i++) bm.addBookmark({ id: 1000 + i, title: 't', category: '', author: '' }, s, 1000 + i);
  assert.equal(bm.loadBookmarks(s).length, bm.MAX_BOOKMARKS);
  s.setItem(bm.BOOKMARKS_KEY, JSON.stringify([{ id: 'x' }, { id: 3, title: 7 }, { id: 3 }, null]));
  assert.deepEqual(bm.loadBookmarks(s).map((b) => [b.id, b.title]), [[3, '']]);
  s.setItem(bm.BOOKMARKS_KEY, 'nope');
  assert.deepEqual(bm.loadBookmarks(s), []);
  assert.deepEqual(bm.loadBookmarks(null), []);
});

test('K6 the Bookmarks tab has its own route', () => {
  const r = parseRoute('#/community/bookmarks');
  assert.equal(r.page, 'community');
  assert.equal(r.params.tab, 'bookmarks');
});

// ---- K7 server welcome message ----

test('K7 the welcome pops up once per join, only for recent joins with a message', () => {
  const now = 10 * 24 * 60 * 60 * 1000;
  const seen = new extras.WelcomeSeen(memStore());
  const servers = [
    { id: 'sv:a', welcome: 'hi', joinedAt: 0 },                                 // founder / joined before K7
    { id: 'sv:b', welcome: '', joinedAt: now - 1000 },                         // no message
    { id: 'sv:c', welcome: 'old', joinedAt: now - extras.WELCOME_FRESH_MS - 1 },// joined long ago
    { id: 'sv:d', welcome: 'hello', joinedAt: now - 1000 },
  ];
  assert.equal(extras.welcomeDue(servers, seen, now)?.id, 'sv:d');
  seen.mark('sv:d', now - 1000);
  assert.equal(extras.welcomeDue(servers, seen, now), null);
  servers[3].joinedAt = now;                                                   // left and joined again
  assert.equal(extras.welcomeDue(servers, seen, now)?.id, 'sv:d');
});

test('K7 the welcome-seen list is kept on the device', () => {
  const store = memStore();
  new extras.WelcomeSeen(store).mark('sv:x', 42);
  assert.equal(new extras.WelcomeSeen(store).has('sv:x', 42), true);
  assert.equal(new extras.WelcomeSeen(store).has('sv:x', 43), false);
  store.setItem(extras.WELCOME_SEEN_KEY, '[1,2');
  assert.equal(new extras.WelcomeSeen(store).has('sv:x', 42), false);
});

test('K7 servers carry the welcome and join time; old payloads read as none', () => {
  const s = normalizeServer({ id: 'sv:1', name: 'S', welcome: 'Hello', joinedAt: 5 });
  assert.equal(s.welcome, 'Hello');
  assert.equal(s.joinedAt, 5);
  const old = normalizeServer({ id: 'sv:2', name: 'Old' });
  assert.equal(old.welcome, '');
  assert.equal(old.joinedAt, 0);
});
