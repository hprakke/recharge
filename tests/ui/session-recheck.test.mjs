import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

// A login reply without the picture (seen live: avatar_url null right after login, filled in by a later /api/me).
const calls = [];
const identities = [];
let meReply = { username: 'ada', avatar_url: '/api/avatars/a.png' };
let meFails = false;
globalThis.window = globalThis.window ?? {};
globalThis.window.recharge = {
  call: async (command, args) => {
    calls.push(command);
    if (command === 'mp.identity') identities.push(args);
    if (command === 'account.login') return { username: 'ada', avatar_url: null };
    if (command === 'account.me') { if (meFails) throw new Error('502'); return meReply; }
    return {};
  },
};

const session = await ui('account/session.js');
const { refreshMpIdentity } = await ui('account/identity.js');
const { primeStyle } = await ui('profile/store.js');

async function settle() { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); }

test('7.20 login re-checks the profile once, so a picture missing from the login reply arrives (regression)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    session.resetSession();
    const seen = [];
    session.onSession((me) => seen.push(me?.avatar_url ?? null));
    await session.signIn('ada', 'pw');
    assert.equal(session.currentUser().avatar_url, null);
    assert.equal(calls.filter((c) => c === 'account.me').length, 0);
    mock.timers.tick(3000);
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.filter((c) => c === 'account.me').length, 1);
    assert.equal(session.currentUser().avatar_url, '/api/avatars/a.png');
    assert.deepEqual(seen, [null, '/api/avatars/a.png']);
  } finally {
    mock.timers.reset();
  }
});

test('7.21 signing out before the re-check cancels it (edge)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    session.resetSession();
    calls.length = 0;
    await session.signIn('ada', 'pw');
    await session.signOut();
    mock.timers.tick(3000);
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.filter((c) => c === 'account.me').length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('7.24 a failed or partial re-check never signs out or drops the picture (edge)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    session.resetSession();
    meReply = { username: 'ada', avatar_url: '/api/avatars/a.png' };
    await session.refreshSession();
    meFails = true;
    await session.recheckProfile();
    assert.equal(session.currentUser()?.avatar_url, '/api/avatars/a.png');
    meFails = false;
    meReply = { username: 'ada', admin: false }; // the app's offline fallback
    await session.recheckProfile();
    assert.equal(session.currentUser()?.avatar_url, '/api/avatars/a.png');
  } finally {
    mock.timers.reset();
    meReply = { username: 'ada', avatar_url: '/api/avatars/a.png' };
  }
});

test('7.25 a saved frame reaches the game without a new session (regression)', async () => {
  session.resetSession();
  await session.refreshSession();
  identities.length = 0;
  primeStyle('ada', {
    name: { mode: 'default', colors: ['#41f88d'], angle: 90, effects: ['glow'], effectColor: null, font: 'vt323', weight: 'normal', spacing: 'normal' },
    avatar: { shape: 'squircle', frame: 'gold', frameColors: [], ornament: 'none', ornamentColor: null, glow: 'none', zoom: 100, x: 50, y: 50, status: 'dot' },
    accent: null,
  });
  refreshMpIdentity();
  await settle();
  const last = identities[identities.length - 1];
  assert.ok(last && Array.isArray(last.ring), 'identity pushed with the ring');
  assert.equal(last.shape, 'squircle');
  assert.deepEqual(last.nameFx, ['glow']);
});
