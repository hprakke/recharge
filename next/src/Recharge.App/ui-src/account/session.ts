/** Who is signed in. The page only ever holds the public profile; the session token stays in the app's C# side. */
import { call } from '../bridge.js';

export interface Me {
  username: string;
  admin: boolean;
  /** A moderator can moderate forum content (delete/close/pin posts, delete replies/comments). Admins are moderators too. */
  moderator: boolean;
  avatar_url?: string | null;
  name_color?: string | null;
  frame?: string;
  frame_colors?: string[];
  banner_color?: string | null;
  banner_url?: string | null;
  accent_color?: string | null;
  bio?: string;
  pronouns?: string | null;
  links?: string[];
}

type Listener = (me: Me | null) => void;

let current: Me | null = null;
let loaded: Promise<Me | null> | null = null;
let listeners: Listener[] = [];

export function currentUser(): Me | null {
  return current;
}

function set(me: Me | null): void {
  const same = JSON.stringify(me) === JSON.stringify(current);
  current = me;
  if (same) return;
  for (const listener of listeners.slice()) {
    try { listener(me); } catch (error) { console.error('session listener failed', error); }
  }
}

function asMe(value: unknown): Me | null {
  const v = value as Partial<Me> | null;
  if (!v || typeof v.username !== 'string' || !v.username) return null;
  return { ...(v as Me), admin: v.admin === true, moderator: v.moderator === true || v.admin === true };
}

/** Whether the signed-in user can moderate community content (a moderator or an admin). */
export function canModerate(): boolean {
  return current?.moderator === true;
}

/** Subscribe to sign-in and sign-out. Returns the unsubscribe function. */
export function onSession(listener: Listener): () => void {
  listeners = listeners.concat(listener);
  return () => { listeners = listeners.filter((entry) => entry !== listener); };
}

/** Ask the app who is signed in (the first call settles it; later calls re-check). */
export function refreshSession(): Promise<Me | null> {
  const pending = call<unknown>('account.me', {}).then(asMe, () => null).then((me) => { set(me); return me; });
  loaded = pending;
  return pending;
}

/** Resolves once the first check has finished. */
export function sessionReady(): Promise<Me | null> {
  return loaded || refreshSession();
}

export async function signIn(username: string, password: string): Promise<Me> {
  const me = asMe(await call<unknown>('account.login', { username, password }));
  if (!me) throw new Error('The hub did not recognise that account.');
  set(me);
  recheckSoon();
  return me;
}

const RECHECK_MS = 2500;

/**
 * The login reply's profile can be incomplete: the app falls back to a bare { username, admin } when its follow-up
 * /api/me fails, and a fresh login was seen with avatar_url null that a later /api/me filled in (#7). Ask once more a
 * moment later so the picture (and everything fed from the session, like the game identity) arrives without a restart.
 */
function recheckSoon(): void {
  setTimeout(() => { void recheckProfile(); }, RECHECK_MS);
}

/**
 * Re-read the signed-in profile in the background. Unlike refreshSession it only ever adopts a full profile for the
 * same user: a failed or partial reply (hub down, a bare { username, admin } fallback) changes nothing, so a hiccup
 * can't sign the user out or strip their picture from the game.
 */
export async function recheckProfile(): Promise<void> {
  const before = current;
  if (!before) return;
  let me: Me | null;
  try { me = asMe(await call<unknown>('account.me', {})); } catch { return; }
  if (!me || !('avatar_url' in me) || current !== before || me.username !== before.username) return;
  set(me);
}

export async function signUp(username: string, password: string): Promise<Me> {
  const me = asMe(await call<unknown>('account.register', { username, password }));
  if (!me) throw new Error('The hub did not accept that account.');
  set(me);
  recheckSoon();
  return me;
}

export async function signOut(): Promise<void> {
  try { await call('account.logout', {}); } finally { set(null); }
}

/** Test hook: forget everything. */
export function resetSession(): void {
  current = null;
  loaded = null;
  listeners = [];
}

export function validateCredentials(username: string, password: string, registering: boolean): string | null {
  if (!username.trim()) return 'Enter a username.';
  if (!password) return 'Enter a password.';
  if (registering && password.length < 4) return 'Choose a password of at least 4 characters.';
  return null;
}
