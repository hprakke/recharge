/** The friend list with presence, requests, add-by-username and blocks. */
import { h } from '../dom.js';
import { go } from '../navigation.js';
import { button } from '../components/button.js';
import { emptyState, errorState } from '../components/emptyState.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { describeError } from '../bridge.js';
import { playerAvatar } from '../community/people.js';
import { authorName } from '../components/itemCard.js';
import { hubAuthor } from '../community/hubUsers.js';
import { profileRoute } from '../community/format.js';
import type { View } from '../community/forum.js';
import { getMyStatus, setMyStatus, socialJson, userPath, type MyStatus } from './api.js';
import { STATUS_EXPIRY_CHOICES, STATUS_MAX, liveStatus } from './chatExtras.js';
import { feedConnected, openFeed, type FeedEvent } from './events.js';
import { joinLobby, parseJoin } from './invites.js';
import { isJoinable, messagesRoute, normalizeFriends, presenceLabel, stateOf, validateUsername, type Friend, type FriendsData } from './model.js';
import { groupFriends, sortFriends, type FriendSort } from './chatTools.js';
import { selectControl } from '../components/select.js';

// S16: how the list is ordered and whether offline friends show; kept while the app runs
let friendSort: FriendSort = 'status';
let onlineOnly = false;
// K8: split the list into Playing / Online / Offline (on unless turned off; kept while the app runs)
let grouped = true;

/** The person's own picture and frame, at list size: the hub's record (picture, frame) with their profile look on top. */
function personAvatar(name: string): HTMLElement {
  const slot = h('span', { className: 'social-avatar' }, playerAvatar({ username: name, avatar_url: '/api/users/' + encodeURIComponent(name) + '/avatar', frame: 'none', frame_colors: [] }, 32));
  void hubAuthor(name).then((author) => {
    if (author && slot.isConnected) slot.replaceChildren(playerAvatar(author, 32));
  });
  return slot;
}

/** The name as a profile link, in the hub name colour, then in the person's own name style once their look is known. */
function personName(name: string): HTMLElement {
  const link = h('a', { className: 'social-name', attrs: { href: profileRoute(name) } }, authorName(name, null, 'author'));
  void hubAuthor(name).then((author) => {
    if (author && author.name_color && link.isConnected) link.replaceChildren(authorName(name, author.name_color, 'author'));
  });
  return link;
}

function presenceDot(friend: Friend): HTMLElement {
  return h('span', { className: 'presence-dot is-' + friend.state, title: presenceLabel(friend.state, friend.detail) });
}

export function friendsView(): View {
  const root = h('div', { className: 'social friends' });
  let data: FriendsData = { friends: [], incoming: [], outgoing: [], blocked: [] };
  let disposed = false;
  let loaded = false;
  let reload = 0;
  let sequence = 0;
  let showBlocked = false;

  const addError = h('p', { className: 'form-error', attrs: { role: 'alert' }, hidden: true });
  const input = h('input', { className: 'input', attrs: { type: 'text', placeholder: 'Add a friend by username', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Username' } });
  const send = button('Send request', { kind: 'primary', icon: 'plus', type: 'submit' });
  const form = h('form', { className: 'social-add' }, input, send);
  const status = h('span', { className: 'social-live dim' });
  const body = h('div', { className: 'social-body' });
  // E9: your own custom status, shown to friends and in member lists
  let myStatus: MyStatus = { statusText: '', statusExpires: 0 };
  const statusBtn = button('Set a status', { kind: 'ghost', icon: 'sparkles', onClick: () => editStatus() });
  statusBtn.classList.add('social-status-btn');
  root.append(h('div', { className: 'social-bar' }, form, statusBtn, status), addError, body);

  function paintMyStatus(): void {
    const shown = liveStatus(myStatus.statusText, myStatus.statusExpires);
    const label = statusBtn.querySelector('.glyph-label');
    if (label) label.textContent = shown || 'Set a status';
    statusBtn.title = shown ? 'Your status: ' + shown + (myStatus.statusExpires ? ' (clears ' + new Date(myStatus.statusExpires).toLocaleString() + ')' : '') : 'Tell your friends what you are up to';
  }

  function editStatus(): void {
    const input = h('input', { className: 'input', attrs: { type: 'text', maxlength: String(STATUS_MAX), placeholder: 'What are you up to?', 'aria-label': 'Status', autocomplete: 'off' } });
    input.value = liveStatus(myStatus.statusText, myStatus.statusExpires);
    let expiry = 0;
    const expirySel = selectControl(STATUS_EXPIRY_CHOICES.map((c) => ({ value: String(c.value), label: c.label })), { label: 'Clear after', value: '0', onChange: (v) => { expiry = Number(v) || 0; } });
    const err = h('p', { className: 'form-error', attrs: { role: 'alert' }, hidden: true });
    const save = (text: string): void => {
      setMyStatus(text, text ? expiry : 0).then((next) => { myStatus = next; paintMyStatus(); toast(next.statusText ? 'Status set' : 'Status cleared', 'success'); })
        .catch((e) => toast('Could not save your status: ' + describeError(e), 'error'));
    };
    modal({
      title: 'Your status',
      body: h('div', { className: 'group-form' }, input, expirySel, err),
      actions: [
        { label: 'Clear', kind: 'secondary', onClick: () => { save(''); } },
        {
          label: 'Save', kind: 'primary', onClick: () => {
            const text = input.value.trim();
            if (text.length > STATUS_MAX) { err.hidden = false; err.textContent = 'A status is ' + STATUS_MAX + ' characters at most.'; return false; }
            save(text);
            return undefined;
          },
        },
      ],
    });
    input.focus();
  }

  function paintStatus(): void {
    const on = feedConnected();
    status.replaceChildren(h('span', { className: 'live-dot' + (on ? ' is-live' : '') }), on ? 'Live' : 'Connecting...');
  }

  async function act(label: string, run: () => Promise<unknown>, done?: string): Promise<void> {
    try {
      await run();
      if (done) toast(done, 'success');
      await load();
    } catch (error) {
      toast(label + ': ' + describeError(error), 'error');
    }
  }

  function row(friend: Friend): HTMLElement {
    const item = h('div', { className: 'social-row' });
    item.appendChild(personAvatar(friend.username));
    const text = h('div', { className: 'social-text' });
    text.appendChild(personName(friend.username));
    text.appendChild(h('div', { className: 'social-sub' }, presenceDot(friend), presenceLabel(friend.state, friend.detail)));
    const custom = liveStatus(friend.status || '', friend.statusUntil || 0);
    if (custom) text.appendChild(h('div', { className: 'social-status', text: custom, title: custom }));   // E9
    item.appendChild(text);
    const actions = h('div', { className: 'social-actions' });
    if (isJoinable(friend.state, friend.join)) {
      const lobbyId = parseJoin(friend.join);
      actions.appendChild(button('Join', { kind: 'primary', icon: 'play', onClick: () => (lobbyId ? void joinLobby(lobbyId) : go('#/maps')) }));
    }
    actions.appendChild(button('Message', { icon: 'forum', onClick: () => go(messagesRoute(friend.username)) }));
    actions.appendChild(button('Remove', { kind: 'ghost', onClick: () => confirmThen('Remove ' + friend.username + '?', friend.username + ' will no longer see when you are online.', 'Remove', () => act('Could not remove', () => socialJson('DELETE', '/api/friends/' + userPath(friend.username)), 'Removed ' + friend.username)) }));
    actions.appendChild(button('Block', { kind: 'danger', onClick: () => confirmThen('Block ' + friend.username + '?', 'You will stop seeing each other everywhere: the friend list, presence and messages.', 'Block', () => act('Could not block', () => socialJson('POST', '/api/blocks', { username: friend.username }), 'Blocked ' + friend.username)) }));
    item.appendChild(actions);
    return item;
  }

  function confirmThen(title: string, text: string, label: string, run: () => void): void {
    modal({ title, body: text, actions: [{ label: 'Cancel', kind: 'secondary' }, { label, kind: 'danger', onClick: () => { run(); } }] });
  }

  function section(title: string, count: number, ...children: Node[]): HTMLElement {
    const box = h('section', { className: 'social-section' });
    box.appendChild(h('h2', { className: 'social-heading' }, title, h('span', { className: 'social-count', text: String(count) })));
    box.append(...children);
    return box;
  }

  function personRow(name: string, ...actions: HTMLElement[]): HTMLElement {
    const item = h('div', { className: 'social-row' });
    item.appendChild(personAvatar(name));
    item.appendChild(h('div', { className: 'social-text' }, personName(name)));
    item.appendChild(h('div', { className: 'social-actions' }, ...actions));
    return item;
  }

  function paint(): void {
    body.replaceChildren();
    if (data.incoming.length > 0) {
      body.appendChild(section('Requests', data.incoming.length, ...data.incoming.map((p) => personRow(p.username,
        button('Accept', { kind: 'primary', icon: 'check', onClick: () => void act('Could not accept', () => socialJson('POST', '/api/friends/accept', { username: p.username }), 'You and ' + p.username + ' are friends')} ),
        button('Decline', { kind: 'ghost', onClick: () => void act('Could not decline', () => socialJson('POST', '/api/friends/decline', { username: p.username })) })))));
    }
    if (data.outgoing.length > 0) {
      body.appendChild(section('Sent requests', data.outgoing.length, ...data.outgoing.map((p) => personRow(p.username,
        h('span', { className: 'dim', text: 'Waiting' }),
        button('Cancel', { kind: 'ghost', onClick: () => void act('Could not cancel', () => socialJson('DELETE', '/api/friends/' + userPath(p.username))) })))));
    }
    const online = data.friends.filter((f) => f.state !== 'offline').length;
    if (data.friends.length === 0) {
      body.appendChild(emptyState('users', 'No friends yet', 'Add someone by username above. They will see your request here.'));
    } else {
      const sorted = sortFriends(data.friends, friendSort, onlineOnly);
      const sortSel = selectControl([{ value: 'status', label: 'Online first' }, { value: 'name', label: 'Name (A-Z)' }, { value: 'recent', label: 'Newest friends' }],
        { label: 'Sort', value: friendSort, onChange: (v) => { friendSort = v === 'name' || v === 'recent' ? v : 'status'; paint(); } });
      const onlyBox = h('input', { attrs: { type: 'checkbox' } });
      onlyBox.checked = onlineOnly;
      onlyBox.addEventListener('change', () => { onlineOnly = onlyBox.checked; paint(); });
      const groupBox = h('input', { attrs: { type: 'checkbox' } });
      groupBox.checked = grouped;
      groupBox.addEventListener('change', () => { grouped = groupBox.checked; paint(); });
      const tools = h('div', { className: 'social-friend-tools' }, h('p', { className: 'dim social-note', text: online + ' online' }), sortSel,
        h('label', { className: 'settings-check' }, groupBox, h('span', { text: 'Group by status' })),
        h('label', { className: 'settings-check' }, onlyBox, h('span', { text: 'Online only' })));
      const rows: HTMLElement[] = !sorted.length ? [h('p', { className: 'dim', text: 'None of your friends are online right now.' })]
        : !grouped ? sorted.map(row)
        : groupFriends(data.friends, friendSort, onlineOnly).flatMap((g) => [
          h('h3', { className: 'social-subheading friend-group-' + g.key }, g.label, h('span', { className: 'social-count', text: String(g.friends.length) })),
          ...g.friends.map(row),
        ]);
      body.appendChild(section('Friends', data.friends.length, tools, ...rows));
    }
    if (data.blocked.length > 0) {
      const toggle = button(showBlocked ? 'Hide' : 'Show', { kind: 'ghost', onClick: () => { showBlocked = !showBlocked; paint(); } });
      const rows = showBlocked ? data.blocked.map((p) => personRow(p.username, button('Unblock', { onClick: () => void act('Could not unblock', () => socialJson('DELETE', '/api/blocks/' + userPath(p.username)), 'Unblocked ' + p.username) }))) : [];
      body.appendChild(section('Blocked', data.blocked.length, toggle, ...rows));
    }
  }

  async function load(): Promise<void> {
    const mine = ++sequence;
    try {
      const next = normalizeFriends(await socialJson('GET', '/api/friends'));
      if (disposed || mine !== sequence) return;
      data = next;
      loaded = true;
      paint();
    } catch (error) {
      if (disposed || mine !== sequence) return;
      if (!loaded) body.replaceChildren(errorState('Friends could not be loaded (' + describeError(error) + ').', () => { void load(); }));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = input.value.trim();
    const problem = validateUsername(name);
    addError.hidden = !problem;
    addError.textContent = problem || '';
    if (problem) return;
    send.disabled = true;
    socialJson<{ status?: string }>('POST', '/api/friends/request', { username: name }).then((reply) => {
      input.value = '';
      toast(reply.status === 'friends' ? 'You are now friends with ' + name : 'Request sent to ' + name, 'success');
      return load();
    }).catch((error) => {
      addError.hidden = false;
      addError.textContent = describeError(error);
    }).finally(() => { send.disabled = false; });
  });

  const stop = openFeed((event: FeedEvent) => {
    if (disposed) return;
    if (event.type === 'presence') {
      const name = String(event.username || '');
      const friend = data.friends.find((f) => f.username.toLowerCase() === name.toLowerCase());
      if (friend) {
        friend.state = stateOf(event.state);
        friend.detail = String(event.detail || '');
        friend.join = String(event.join || '');
        if (typeof event.status === 'string') { friend.status = event.status; friend.statusUntil = Number(event.statusUntil) || 0; }
        paint();
      }
    } else if (event.type === 'friends' || event.type === 'reset' || event.type === 'connected') {
      window.clearTimeout(reload);
      reload = window.setTimeout(() => void load(), 150);
    }
    if (event.type === 'connected' || event.type === 'disconnected') paintStatus();
  });
  paintStatus();
  paintMyStatus();
  void getMyStatus().then((s) => { if (!disposed) { myStatus = s; paintMyStatus(); } }).catch(() => undefined);

  return {
    element: root,
    ready: load(),
    dispose(): void { disposed = true; window.clearTimeout(reload); stop(); },
  };
}
