/** DOTnet lobby invites (#28): your lobby as presence (friends get a working Join), and invite messages that render as
 *  a card with a Join button. Joining sends lobby.join to the running game, or launches it modded with that intent. */
import { h } from '../dom.js';
import { call, describeError } from '../bridge.js';
import { button } from '../components/button.js';
import { toast } from '../components/toast.js';
import { currentUser } from '../account/session.js';
import { setPresence } from './events.js';

export interface Invite { lobbyId: number; name: string }

const INVITE = /^\[dotnet-invite lobby=(\d{1,9})(?: name="([^"\]\n]{0,64})")?\]$/;
const JOIN = /^lobby:(\d{1,9})$/;

/** The message text for an invite: plain text, so older apps still show something readable. */
export function inviteText(invite: Invite): string {
  const name = invite.name.replace(/["\]\n]/g, '').slice(0, 64);
  return '[dotnet-invite lobby=' + invite.lobbyId + (name ? ' name="' + name + '"' : '') + ']';
}

export function parseInvite(text: string): Invite | null {
  const m = INVITE.exec(text.trim());
  if (!m) return null;
  const lobbyId = Number(m[1]);
  return lobbyId > 0 ? { lobbyId, name: m[2] || '' } : null;
}

/** The presence "join" value for a lobby, and back. */
export function joinValue(lobbyId: number): string { return 'lobby:' + lobbyId; }
export function parseJoin(join: string): number | null {
  const m = JOIN.exec(join || '');
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** The lobby the game is in right now, or null (game closed, not in a lobby). */
export async function currentLobby(): Promise<Invite | null> {
  try {
    const state = await call<Record<string, unknown>>('game.state');
    const lobby = state && state.running === true ? state.lobby as { id?: unknown; name?: unknown } | null : null;
    if (!lobby || typeof lobby.id !== 'number' || lobby.id <= 0) return null;
    return { lobbyId: lobby.id, name: typeof lobby.name === 'string' ? lobby.name : '' };
  } catch {
    return null;
  }
}

export async function joinLobby(lobbyId: number): Promise<void> {
  const intent = { kind: 'lobby.join', args: { lobbyId } };
  try {
    const state = await call<{ running?: boolean }>('game.state').catch(() => null);
    const running = state?.running === true; // linked to the app, so it takes intents
    if (running) await call('game.intent', intent);
    else await call('game.launch', { modded: true, intent });
    toast(running ? 'Joining the lobby in game' : 'Starting IGTAP to join the lobby');
  } catch (e) {
    toast('Could not join: ' + describeError(e), 'error');
  }
}

export function inviteCard(invite: Invite): HTMLElement {
  return h('div', { className: 'msg-invite' },
    h('div', { className: 'msg-invite-text' },
      h('strong', { text: 'DOTnet lobby invite' }),
      h('span', { text: invite.name || 'Lobby #' + invite.lobbyId })),
    button('Join', { kind: 'primary', icon: 'play', onClick: () => void joinLobby(invite.lobbyId) }));
}

let presenceTimer = 0;
let lastPresence = '';

/** While the app runs: friends see "In lobby: <name>" with a Join while the game is in a lobby, "Online" otherwise. */
export function initLobbyPresence(): void {
  if (presenceTimer) return;
  const tick = async (): Promise<void> => {
    if (!currentUser()?.username) return;
    const lobby = await currentLobby();
    const key = lobby ? 'lobby|' + lobby.lobbyId + '|' + lobby.name : 'online';
    if (key === lastPresence) return;
    lastPresence = key;
    if (lobby) setPresence('lobby', lobby.name, joinValue(lobby.lobbyId));
    else setPresence('online');
  };
  presenceTimer = window.setInterval(() => void tick(), 10000);
  void tick();
}
