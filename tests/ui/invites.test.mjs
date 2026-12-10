// #28: DOTnet lobby invites in messages and presence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './_ui.mjs';

const { inviteText, parseInvite, joinValue, parseJoin } = await ui('social/invites.js');

test('an invite round-trips through its message text', () => {
  assert.deepEqual(parseInvite(inviteText({ lobbyId: 12, name: "Flipped's lobby" })), { lobbyId: 12, name: "Flipped's lobby" });
  assert.deepEqual(parseInvite('[dotnet-invite lobby=7]'), { lobbyId: 7, name: '' });
});

test('names cannot break out of the invite', () => {
  const text = inviteText({ lobbyId: 3, name: 'a"] [x\nb' });
  assert.equal(parseInvite(text).lobbyId, 3);
  assert.ok(!parseInvite(text).name.includes('"'));
});

test('ordinary messages and bad ids are not invites', () => {
  for (const t of ['hello', '[dotnet-invite lobby=0]', '[dotnet-invite lobby=abc]', 'see [dotnet-invite lobby=4]']) assert.equal(parseInvite(t), null, t);
});

test('presence join values', () => {
  assert.equal(parseJoin(joinValue(42)), 42);
  assert.equal(parseJoin('map:foo'), null);
  assert.equal(parseJoin(''), null);
});
