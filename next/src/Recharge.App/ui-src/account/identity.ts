/**
 * Feeds the game the signed-in Recharge name + colour so multiplayer (the in-game
 * player labels and the Lobbies cards) shows it instead of the Steam persona name.
 * Pushes on every session change and once at startup; a blank name (logged out)
 * clears it in the app so the Steam name comes back.
 */
import { call } from '../bridge.js';
import { currentUser, onSession, sessionReady, type Me } from './session.js';
import { hubImagePath } from '../community/format.js';
import { forgetStyle, watchStyle, type ChipStyle } from '../profile/store.js';
import { gameLook } from './gameStyle.js';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A plain #rrggbb colour (upper-cased), or null. */
function solidHex(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return HEX.test(text) ? text.toUpperCase() : null;
}

/** The #rrggbb stops inside a CSS linear-gradient(...) name colour, in order. */
function gradientStops(value: string | null | undefined): string[] {
  if (typeof value !== 'string' || !value.includes('gradient')) return [];
  const found = value.match(/#[0-9a-fA-F]{6}/g);
  return found ? found.map((hex) => hex.toUpperCase()) : [];
}

/** What mp.identity gets for this session: a blank name when logged out (the game falls back to the Steam name). */
export function identityPayload(me: Me | null, style: ChipStyle | null = null): Record<string, unknown> {
  if (!me || !me.username) return { name: '' };
  const raw = me.name_color ?? null;
  const look = gameLook(me, style);
  // The profile's name style wins (it is what the app shows); the account's name colour is the fallback.
  const stops = look.nameStops.length >= 2 ? look.nameStops : look.nameStops.length === 1 ? [] : gradientStops(raw);
  const nameColor = look.nameStops[0] || solidHex(raw) || stops[0] || '#FFFFFF';
  const payload: Record<string, unknown> = { name: me.username, nameColor };
  if (stops.length >= 2) payload.gradient = stops;
  // Frame, avatar shape and name effects, drawn the same above the player and in the chat box (#7).
  if (look.ring) {
    payload.ring = look.ring.colors;
    payload.ringSquare = look.ring.square;
    payload.ringSpin = look.ring.spin;
    payload.ringGap = look.ring.gap;
    payload.ringWeight = look.ring.weight;
  }
  payload.shape = look.shape;
  if (look.nameFx.length) payload.nameFx = look.nameFx;
  if (look.fxColor) payload.fxColor = look.fxColor;
  // The profile picture and banner show on the player's ghost in multiplayer. The hub can send them as full URLs
  // or with a ?query; mp.identity and the game accept only a bare /api/avatars/.. or /api/banners/.. path, so pass
  // them through hubImagePath like every other hub image, or they were dropped and no picture showed (#7).
  const avatar = hubImagePath(me.avatar_url);
  if (avatar) payload.avatar = avatar;
  const banner = hubImagePath(me.banner_url);
  if (banner) payload.banner = banner;
  const bannerColor = solidHex(me.banner_color);
  if (bannerColor) payload.bannerColor = bannerColor;
  return payload;
}

let lastSent = '';
let styleFor = '';
let lastStyle: ChipStyle | null = null;

function send(me: Me | null, style: ChipStyle | null): void {
  const payload = identityPayload(me, style);
  const text = JSON.stringify(payload);
  if (text === lastSent) return;
  lastSent = text;
  void call('mp.identity', payload).catch(() => { lastSent = ''; });
}

function push(me: Me | null): void {
  if (!me?.username) { styleFor = ''; lastStyle = null; send(me, null); return; }
  const name = me.username;
  if (styleFor !== name) { styleFor = name; lastStyle = null; }
  send(me, lastStyle);
  // The profile look (frame, name effects) loads separately from the social server (cached; a hit answers at once).
  watchStyle(name, (style) => {
    if (styleFor !== name) return;
    lastStyle = style;
    send(me, style);
  });
}

/**
 * Push the identity again with the current profile look. Session changes push on their own, but a frame or name-effect
 * change only touches the style cache, so the profile editor calls this after saving (the cache is primed then), and a
 * game launch calls it with refetch to pick up changes made elsewhere.
 */
export function refreshMpIdentity(refetch = false): void {
  const me = currentUser();
  if (refetch && me?.username) forgetStyle(me.username);
  push(me);
}

/** Wire the identity push into the session. Safe to call once at app startup. */
export function initMpIdentity(): void {
  onSession(push);
  void sessionReady().then(push, () => {});
}
