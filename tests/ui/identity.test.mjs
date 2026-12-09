import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { identityPayload } = await ui('account/identity.js');

const me = (extra) => ({ username: 'ada', name_color: '#00ff00', ...extra });

test('7.1 a full hub URL avatar/banner reaches the game as a bare /api path', () => {
  const p = identityPayload(me({
    avatar_url: 'https://codecade.co.za/recharge/api/avatars/ada-1.png',
    banner_url: 'https://codecade.co.za/recharge/api/banners/ada-b.png',
  }));
  assert.equal(p.avatar, '/api/avatars/ada-1.png');
  assert.equal(p.banner, '/api/banners/ada-b.png');
});

test('7.2 a cache-busting ?query is dropped', () => {
  const p = identityPayload(me({ avatar_url: '/api/avatars/ada-1.png?v=17' }));
  assert.equal(p.avatar, '/api/avatars/ada-1.png');
});

test('7.3 a bare hub path still passes as is (neighbour)', () => {
  assert.equal(identityPayload(me({ avatar_url: '/api/avatars/ada-1.png' })).avatar, '/api/avatars/ada-1.png');
});

test('7.4 non-hub URLs and missing pictures are left out', () => {
  assert.equal('avatar' in identityPayload(me({ avatar_url: 'https://evil.example/x.png' })), false);
  assert.equal('avatar' in identityPayload(me({ avatar_url: null })), false);
  assert.equal('banner' in identityPayload(me({})), false);
});

test('7.5 name, colour and logged-out payloads unchanged', () => {
  assert.deepEqual(identityPayload(null), { name: '' });
  const p = identityPayload(me({}));
  assert.equal(p.name, 'ada');
  assert.equal(p.nameColor, '#00FF00');
});
