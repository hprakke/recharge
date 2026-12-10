// Shadow bot for DOTnet: hosts a lobby, waits for you to join, then copies
// everything you do 1 second later - position, facing, animation and your
// dash/double-jump indicators, taken from the relay's snapshots and your
// "ind" messages. Positions are the world-space values
// DOTnet clients send, so it lines up across FloatingOrigin shifts too.
//
// Usage:
//   node shadow-bot.js [host] [port] [lobbyName] [botName] [delaySeconds] [followName] [--skin=<folder>] [--copy-avatar]
// Defaults: codecade.co.za 443 (the public relay), "Shadow Bot", "Shadow", 1,
// and whoever joins first. For local tests run the relay on your machine
// (dotnet run --project next/src/Recharge.Relay, port 7777) and pass 127.0.0.1 7777.
//   --skin=<folder>  wear this skin folder (a name you don't have shows the
//                    "skin not installed" hint on the ghost)
//   --copy-avatar    show the followed player's profile picture as the bot's own
//   --avatar=<path>  show this hub picture (/api/avatars/..) on the bot's nameplate
//   --gradient=#rrggbb,#rrggbb[,..]  gradient name colours (2+ stops)
//   --chat=<text>    say this in the lobby chat when a player joins
//   --frame=<id>[:#c1,#c2]  wear this Recharge profile frame (ids from community/format.ts FRAME_PICKER)
//   --shape=<circle|squircle|hex|diamond>  picture shape
//   --fx=<shimmer+glow+outline+pixel+rainbow+pulse>  name effects; --fx-color=#rrggbb for outline/glow
//                    (frame/shape/fx are sent as the "lk" game_msg, converted by the app's own
//                    account/gameStyle.js: build the UI first, node next/tools/build-ui.mjs)
//   --join=<lobbyId> join that lobby as a guest instead of hosting one, and follow its host;
//                    a joined bot reports no abilities (a fresh guest), so a Co-op round's own
//                    abilities/money aren't changed by it; --all-abilities to report them anyway
//   --sync-file=<path> mirror the host's Co-op state (coopSync + coopDelta: money, global upgrades,
//                    abilities, course upgrades/boxes) into this JSON file, like a guest's save
//
// Hosting, it always reports every ability unlocked (dash, wall jump, double jump,
// block swap) and ready, so Co-op rounds and the Host Panel see it that way.
const crypto = require('crypto');

const argv = process.argv.slice(2);
const flags = argv.filter((a) => a.startsWith('--'));
const [HOST = 'codecade.co.za', PORT = '443', LOBBY_NAME = 'Shadow Bot', BOT_NAME = 'Shadow', DELAY_S = '1', FOLLOW = ''] = argv.filter((a) => !a.startsWith('--'));
const SKIN = (flags.find((f) => f.startsWith('--skin=')) || '').slice('--skin='.length);
const COPY_AVATAR = flags.includes('--copy-avatar');
const flag = (name) => (flags.find((f) => f.startsWith(`--${name}=`)) || '').slice(name.length + 3);
// Git Bash rewrites a bare /api/.. argument into a Windows path (C:/Program Files/Git/api/..); keep the /api/.. part.
const AVATAR = ((a) => (a.includes('/api/') ? a.slice(a.indexOf('/api/')) : a))(flag('avatar'));
const GRADIENT = flag('gradient');
const CHAT = flag('chat');
const FRAME = flag('frame');
const SHAPE = flag('shape') || 'circle';
const FX = flag('fx');
const FX_COLOR = flag('fx-color');
const JOIN = parseInt(flag('join'), 10) || 0;
const ALL_ABILITIES_FLAG = !JOIN || flags.includes('--all-abilities');
const SYNC_FILE = flag('sync-file');
const mirror = { currencies: {}, upgrades: {}, abilities: {}, courses: {}, syncs: 0, deltas: 0, last: null };

// Mirrors a host's Co-op message the way CoopMode applies it on a guest (host currency is absolute).
function mirrorCoop(p) {
  if (p.k === 'coopSync') {
    mirror.syncs++;
    Object.assign(mirror.upgrades, p.upgrades || {});
    Object.assign(mirror.abilities, p.abilities || {});
    for (const [n, c] of Object.entries(p.courses || {})) mirror.courses[n] = c;
  } else if (p.k === 'coopDelta') {
    mirror.deltas++;
    for (const [u, d] of Object.entries(p.upgrades || {})) mirror.upgrades[u] = (mirror.upgrades[u] || 0) + d;
    Object.assign(mirror.abilities, p.abilities || {});
    for (const [n, c] of Object.entries(p.courses || {})) {
      const t = (mirror.courses[n] ||= { localUpgrades: {}, boxTimesUsed: {} });
      for (const [k, d] of Object.entries(c.localUpgrades || {})) t.localUpgrades[k] = (t.localUpgrades[k] || 0) + d;
      for (const [k, d] of Object.entries(c.boxTimesUsed || {})) t.boxTimesUsed[k] = (t.boxTimesUsed[k] || 0) + d;
    }
  } else return;
  if (p.currencyAbs) Object.assign(mirror.currencies, p.currencyAbs);
  mirror.last = new Date().toISOString();
  require('fs').writeFileSync(SYNC_FILE, JSON.stringify(mirror, null, 1));
}
let lookPayload = null; // the "lk" game_msg, built below from the app's own frame conversion

async function buildLook() {
  if (!FRAME && !FX && SHAPE === 'circle') return;
  const path = require('path');
  const { pathToFileURL } = require('url');
  const ui = (p) => import(pathToFileURL(path.join(__dirname, '../next/src/Recharge.App/ui', p)).href);
  const { gameRing } = await ui('account/gameStyle.js');
  const { ringFor } = await ui('community/format.js');
  const [frameId, colors = ''] = FRAME.split(':');
  const ring = frameId ? gameRing(ringFor(frameId, colors ? colors.split(',') : [])) : null;
  if (frameId && !ring) console.log(`unknown frame ${frameId}: no ring`);
  const p = { k: 'lk', s: SHAPE };
  if (ring) {
    p.r = ring.colors.map((c) => c.slice(1)).join('');
    p.f = (ring.square ? 1 : 0) | (ring.spin ? 2 : 0) | (ring.gap ? 4 : 0);
    p.w = ring.weight;
  }
  if (FX) p.x = FX.split('+').join(',');
  if (FX_COLOR) p.c = FX_COLOR;
  lookPayload = p;
  console.log('look:', JSON.stringify({ ...p, r: p.r ? p.r.length / 8 + ' colours' : undefined }));
}
const DELAY_MS = parseFloat(DELAY_S) * 1000;
const SEND_HZ = 30;
const NAME_COLOR = '#B48CFF';
const DOT_COLOR = '#6A3DFF';
const ALL_ABILITIES = { dash: true, wallJump: true, doubleJump: true, blockSwap: true };

// Same rule as MpNetClient.BuildUri: 443 is the portal-proxied wss relay.
const url = PORT === '443' ? `wss://${HOST}/dotnet` : `ws://${HOST}:${PORT}/`;
const token = crypto.randomBytes(16).toString('hex'); // reclaims our lobby after a reconnect

let ws = null;
let lobbyId = 0;
let targetId = 0;
let lastSeenTargetAt = 0;
const buffer = []; // { at, x, y, facingRight, animState, animSpeed, isPaused }, oldest first
let current = null; // the state we're showing
let targetAvatar = ''; // the followed player's avatar path (--copy-avatar)
const indBuffer = []; // { at, d, j } - the target's air dashes/jumps left, oldest first

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function pickTarget(players) {
  if (targetId && players.some((p) => p.id === targetId)) return players.find((p) => p.id === targetId);
  const others = players.filter((q) => q.name !== BOT_NAME);
  const p = FOLLOW ? others.find((q) => q.name === FOLLOW) : others[0];
  if (p && p.id !== targetId) {
    targetId = p.id;
    if (CHAT) send({ type: 'chat', text: CHAT });
    buffer.length = 0;
    indBuffer.length = 0;
    console.log(`following ${p.name} ${DELAY_MS / 1000}s behind`);
  }
  return p;
}

function connect() {
  console.log('connecting to', url);
  ws = new WebSocket(url);
  ws.addEventListener('open', () => send(JOIN ? { type: 'join_lobby', lobbyId: JOIN, playerName: BOT_NAME } : { type: 'host', name: LOBBY_NAME, playerName: BOT_NAME, token }));
  ws.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'hosted') {
      lobbyId = msg.lobbyId;
      console.log(`hosting "${msg.name}" (#${lobbyId}) - waiting for a player to join`);
    } else if (msg.type === 'joined') {
      lobbyId = msg.lobbyId;
      console.log(`joined "${msg.name}" (#${lobbyId})`);
    } else if (msg.type === 'join_failed') {
      console.error(JOIN ? 'join failed:' : 'host failed:', msg.reason);
    } else if (msg.type === 'snapshot') {
      const p = pickTarget(msg.players || []);
      if (!p) return;
      lastSeenTargetAt = Date.now();
      if (COPY_AVATAR && typeof p.avatar === 'string' && p.avatar !== targetAvatar) {
        targetAvatar = p.avatar;
        console.log(`copying avatar ${targetAvatar || '(none)'}`);
      }
      buffer.push({ at: Date.now(), x: p.x, y: p.y, facingRight: p.facingRight, animState: p.animState, animSpeed: p.animSpeed, isPaused: p.isPaused });
    } else if (SYNC_FILE && msg.type === 'game_msg' && msg.payload && (msg.payload.k === 'coopSync' || msg.payload.k === 'coopDelta')) {
      mirrorCoop(msg.payload);
    } else if (msg.type === 'game_msg' && msg.from === targetId && msg.payload && msg.payload.k === 'ind') {
      indBuffer.push({ at: Date.now(), d: msg.payload.d, j: msg.payload.j });
    } else if (msg.type === 'chat') {
      console.log(`[chat] ${msg.from}: ${msg.text}`);
    }
  });
  ws.addEventListener('close', () => {
    console.log('disconnected - reconnecting in 3s');
    lobbyId = 0;
    setTimeout(connect, 3000);
  });
  ws.addEventListener('error', (e) => console.error('error:', e.message || e));
}

setInterval(() => {
  if (!lobbyId) return;
  if (targetId && Date.now() - lastSeenTargetAt > 5000) {
    console.log('target left - waiting for a player to join');
    targetId = 0;
    buffer.length = 0;
    indBuffer.length = 0;
  }

  // Indicator changes replay on the same delay as movement.
  while (indBuffer.length > 0 && indBuffer[0].at <= Date.now() - DELAY_MS) {
    const { d, j } = indBuffer.shift();
    send({ type: 'game_msg', payload: { k: 'ind', d, j } });
  }

  // Play back what the target did DELAY_MS ago, interpolating position
  // between the two snapshots around that moment.
  const playAt = Date.now() - DELAY_MS;
  while (buffer.length >= 2 && buffer[1].at <= playAt) buffer.shift();
  if (buffer.length > 0 && buffer[0].at <= playAt) {
    const a = buffer[0];
    const b = buffer[1];
    const k = b ? (playAt - a.at) / (b.at - a.at) : 0;
    current = b ? { ...a, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } : a;
  }
  if (!current) return; // nobody to copy yet - don't appear until there is

  send({
    type: 'state',
    x: current.x,
    y: current.y,
    facingRight: current.facingRight,
    animState: current.animState,
    animSpeed: current.animSpeed,
    isPaused: current.isPaused,
    name: BOT_NAME,
    nameColor: NAME_COLOR,
    dotColor: DOT_COLOR,
    ...(SKIN ? { skin: SKIN } : {}),
    ...(COPY_AVATAR && targetAvatar ? { avatar: targetAvatar } : AVATAR ? { avatar: AVATAR } : {}),
    ...(GRADIENT ? { nameGradient: GRADIENT } : {}),
  });
}, 1000 / SEND_HZ);

// Ready (+ every ability unlocked when hosting or --all-abilities), re-sent like real clients do.
setInterval(() => {
  if (!lobbyId) return;
  send({ type: 'game_msg', payload: { k: 'ready', ready: true } });
  if (ALL_ABILITIES_FLAG) send({ type: 'game_msg', payload: { k: 'coopDelta', abilities: ALL_ABILITIES } });
  if (lookPayload) send({ type: 'game_msg', payload: lookPayload });
}, 2000);

buildLook().then(connect, (e) => { console.log('look failed:', e.message); connect(); });
