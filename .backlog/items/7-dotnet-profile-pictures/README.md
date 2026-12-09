# 7. Fix profile pictures not showing in DOTnet (next to player name)

- **Type:** bug
- **Area:** app UI → in-game (DOTnet ghost nameplates)
- **Branch:** `fix/dotnet-3-7` (shared with #3–#6) · **PR:** —
- **Status:** in progress: all scope coded, unit/bridge/relay tested; in-game check waits for the Steam test

## Problem / goal

Other players' profile pictures don't show above their name on DOTnet ghosts.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Test multiplayer how? | Do all fixes; multiplayer/lobby testing waits (user, 2026-12-09) |
| Live services? | Local testing only; no pushes, no live hub/relay/game calls; the Steam game only with the user present (user, 2026-12-09) |

## Root cause (from the code; not yet confirmed in a lobby)

The picture travels: app session (`me.avatar_url`) → `mp.identity` → `identity.json` in the game folder → the Net
module sends it in its state → relay → other players' `MpImageCache` fetches `HubBase + path`.

Every step after the first accepts only a **bare** hub path: `MultiplayerCommands.ReadApiPath` (C#) and
`Network.NonEmptyPath` / `MpImageCache.Request` (game) require `/api/avatars/..` or `/api/banners/..`. But
`account/identity.ts` passed `me.avatar_url` / `banner_url` through untouched. Everywhere else the app runs hub image
links through `hubImagePath()` (`community/format.ts`), which strips a full `https://…/recharge` prefix and a `?query`,
which shows the hub does send those forms. A full URL or a `?v=` path was dropped at `ReadApiPath`, so
`identity.json` had no `avatar` and no ghost showed one.

Unconfirmed: the live hub wasn't sampled for a user with an avatar (local-only rule). If pictures still don't show
after this fix, check `identity.json` for an `avatar` entry first, then the ghost side (`Ghosts.cs` `ApplyNameplatePart`).

## Scope added (user, 2026-12-09)

From the user's backlog notes, folded into #7:
1. The profile picture appears **above** the player (today it is drawn at the centre of the nameplate, behind the
   name text: seen in the bot lobby, `7.7-before-nameplate-zoom.png`).
2. The picture and the gradient name also appear in the **chat box** (today a chat line is plain name + text).
3. The picture supports the **profile frames** from Recharge (`frame`, `frame_colors` on the account).
4. The gradient name supports the **animations and glints** of Recharge's gradients.
5. All of it looks and behaves the same above the player and in the chat box, at the same time.

Bugs found with this item:
- **Session drops the picture at login:** right after logging in to the test app the UI session had
  `avatar_url: null` (picture already set, user 2026-12-09); `account.me` and a session refresh returned it, and only
  then did `identity.json` get `avatar`. Cause not yet found.
- **Chat line layout:** in the in-game chat box the name sits at the left edge and the text at the far right
  (`7.7-before-nameplate-chat.png`).

## Acceptance criteria

- [x] A full-URL or `?query` avatar/banner reaches `identity.json` as a bare `/api/...` path.
- [x] Bare paths unchanged; non-hub URLs still rejected; name, colour and logged-out payloads unchanged.
- [ ] In a lobby, a peer with a profile picture shows it above their name (needs two clients; waits).
- [ ] Picture shown above the player, not behind the name. (coded; in-game check)
- [ ] Chat box lines show the sender's picture and gradient name. (coded; in-game check)
- [ ] Picture uses the sender's Recharge profile frame (style + colours); name gradient animates/glints as in Recharge. (coded: data path unit + relay tested; drawing needs the in-game check)
- [ ] Above-player and chat-box rendering match and update together. (one shared renderer, `MpLook.cs`; in-game check)
- [x] The picture reaches the game right after login (no session refresh needed). (unit 7.20)
- [ ] Chat line: text follows the name instead of sitting at the far right. (coded; in-game check)

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 7.1 | unit (regression) | `avatar_url`/`banner_url` are full hub URLs | `/api/avatars/..`, `/api/banners/..` | ✅ | `tests/ui/identity.test.mjs` |
| 7.2 | unit (regression) | `avatar_url` has `?v=17` | query dropped | ✅ | same |
| 7.3 | unit (neighbour) | bare `/api/avatars/..` | unchanged | ✅ | same |
| 7.4 | unit (edge) | non-hub URL, null, missing | left out | ✅ | same |
| 7.5 | unit (neighbour) | logged out; name + colour | `{ name: '' }`; name/colour as before | ✅ | same |
| 7.6 | in-game | two clients in a lobby, one with a picture | picture above the peer's name | ✅ 2026-12-09 with the bot as the second client (same check as 7.27) | `evidence/7.27-after-nameplate.png` |
| 7.10–7.16 | unit | frame CSS → 72 ring colours: solid, split, repeating dashes, blends, linear, every picker frame, unreadable | right colour at each angle; spin/square kept; unreadable dropped | ✅ | `tests/ui/gameStyle.test.mjs` |
| 7.17–7.19 | unit | profile style → game look → identity payload | frame, shape, effects, name style wins over `name_color`; old payload unchanged without a style | ✅ | same |
| 7.20 | unit (regression) | login reply has `avatar_url: null`, a later `/api/me` has it | picture arrives 2.5 s after login without a restart | ✅ fails before, passes after | `tests/ui/session-recheck.test.mjs` |
| 7.21 | unit (edge) | sign out before the re-check | no re-check | ✅ | same |
| 7.24 | unit (edge) | re-check fails (502) or returns the offline `{username, admin}` | still signed in, picture kept | ✅ | same |
| 7.25 | unit (regression) | profile editor saves a new frame | identity re-pushed with the ring (before: only on a new session) | ✅ | same |
| 7.22 | component | `mp.identity` with a styled look (via the running app, fake game folder) | `identity.json` has ring (72), shape, effects | ✅ | `evidence/7.22-after-identity-styled.json` |
| 7.23 | component (edge) | 71 ring colours, unknown shape/effect, bad colour, weight 5 | dropped / deduped / clamped to 0.3 | ✅ | `evidence/7.23-after-identity-rejects.json` |
| 7.26 | integration | bot with `--frame --shape --fx` on the local relay, second client listening | `lk` game_msg arrives with 72 colours, shape, flags, effects | ✅ | `evidence/7.26-after-relay-look.txt` |
| 7.27 | in-game | bot lobby: bot with picture, frame `s-spin-dashed`, hex shape, gradient + shimmer + pulse, says "test" | picture in a spinning dashed hex frame **above** the name; name glints and pulses; chat line shows the same picture/frame/name with the text right after the name | ✅ | `evidence/7.27-after-nameplate.png`, `evidence/7.27-after-animation.png`, `evidence/7.27-after-chat.png` |
| 7.29 | in-game (regression) | same lobby; bot's chat arrives before its first look; open Pause → F4 lobby panel | HUD chat line styled without a redraw by hand; lobby-panel name visible (before: name box shorter than the font line, name hidden) with the text after it | ✅ | `evidence/7.29-before-lobby-chat.png`, `evidence/7.29-after-lobby-chat.png` |
| 7.28 | in-game | same, `Player.log` | `[MpImageCache] loaded /api/avatars/..` (or a `failed` line saying why) | ✅ | `evidence/7.28-after-Player.log` |

**Lobby test setup (2026-12-09):** app logged in (the user logs in) → check `identity.json` in the game folder has `avatar`; local relay + `tools/shadow-bot.js ... --copy-avatar` makes the bot wear the joiner's picture path, so the user's own picture showing on the bot's ghost proves app → game → relay → game. The game downloads the image from the live hub (read only; user's OK needed). Bot side checked without the game: the relay passes the copied `avatar`.


### Regression proof

`identityPayload` was split out of `push()` for this fix, so on the old code the test can't run (all 5 fail with
"not a function": `evidence/regression-before.txt`). The failing behaviour is the old line
`if (typeof me.avatar_url === 'string' && me.avatar_url) payload.avatar = me.avatar_url;` (raw value) feeding
`ReadApiPath`, which accepts only `/api/avatars/..`. After: 5/5 pass (`evidence/regression-after.txt`).

## Change notes (scope added, 2026-12-09)

- **App** `account/gameStyle.ts` (new): samples the profile frame's CSS background (`ringFor`) into 72 colours
  clockwise from the top, plus square/spin/gap/weight; picks the avatar shape and the game-drawable name effects
  (shimmer, glow, outline, pixel, rainbow, pulse). `identity.ts` adds them to `mp.identity`, watches the profile style
  (social server cache) and re-pushes when it arrives; `refreshMpIdentity()` after a profile save and on Play modded.
- **App** `Bridge/MultiplayerCommands.cs`: `mp.identity` validates and writes `ring`, `ringSquare/Spin/Gap/Weight`,
  `shape`, `nameFx`, `fxColor` into `identity.json`.
- **Login bug** `account/session.ts`: a background `recheckProfile()` 2.5 s after login/sign-up adopts only a full
  profile for the same user (never signs out, never drops fields). Root cause not proven (live hub not sampled): the
  login reply's `/api/me` had `avatar_url: null` once; a later one had it.
- **Game** `Recharge.Module.Net/Dotnet/MpLook.cs` (new): `MpLook` (identity.json / wire), `MpLooks` (by player id;
  chat lines matched by name), `MpAvatarArt` (picture cut to circle/squircle/hex/diamond; ring texture with gap;
  3 s spin like the app), `MpNameFx` (per-letter colours: gradient, rainbow 6 s, shimmer glint 2.8 s, pulse 1.8 s),
  `MpChatRow` ([picture+frame] [name] [text], shared by the chat box and the lobby panel).
- Looks travel as `game_msg` `k:"lk"` (relay unchanged): on change and every 4 s.
- **Nameplate** (`Ghosts.cs`): picture + frame above the name (y 128, 46 units), the pause glyph moves above it while
  a picture shows; glow/outline/pixel shadow as copies behind the name; pulse scales the name.
- **Chat**: text now follows the name (it was right-aligned in a fixed column).
- **Diagnostics**: `MpImageCache` logs every picture load and failure (they were silent; the 7.7 before shot most
  likely shows no picture at all, the green dot being the dash indicator).
- **Chat race** (found in game): a chat line that arrives before the sender's first look stayed unstyled. `MpChatRow`
  now retries the name match every 0.5 s for 30 s and bumps `ResolveVersion`; the HUD chat and lobby panel redraw on it.
- **Lobby panel names** (found in game, 7.29): the name box was shorter than the pixel font's line, so the name was
  hidden; it now takes the text's preferred height.
- **Removed** `MpNetworkManager.GradientSpansRGBA` (its only caller now uses `MpNameFx.Markup`).
- **Limits**: chat uses TMP's outline for outline/glow; pixel shadow is skipped in chat (needs a material change).
  Avatar zoom/offset, ornaments and the avatar glow aren't drawn.
- **Harness**: `tools/shadow-bot.js` `--frame=<id>[:#c1,#c2] --shape= --fx=a+b --fx-color=`.

## Change notes (first part)

- **What changed:** `ui-src/account/identity.ts`: the payload is built by a new exported `identityPayload(me)`, and
  avatar/banner go through `hubImagePath()`. New `tests/ui/identity.test.mjs`.
- **Why / root cause:** see above.
- **User-visible effect:** players' profile pictures and banners can reach other players' DOTnet nameplates.
- **Risk / areas touched:** app only (no loader DLL); the identity file now carries a path where it used to carry
  nothing.
- **Loader DLLs re-staged:** n/a for this item (the branch restages Module.Net/ModApi for #3).
- **Not done / follow-ups:** in-lobby check (7.6).

## Review and smoke

- Code review (branch, high, 2026-12-09, second pass): for #7, the background re-check could sign out or strip the
  picture on a hub error (fixed: `recheckProfile`), style changes never reached the game (fixed:
  `refreshMpIdentity`), name-effect copies used unsanitised text (fixed). Others are in #3/#4/#5.
- Code review (branch, high, 2026-12-09): one nit. Stripping `?v=` could keep a stale picture in peers' ghost
  cache if the hub reuses the file path on re-upload. Check the hub's avatar naming during the lobby test (7.6).
- Smoke test (2026-12-09, branch fix/dotnet-3-7 incl. #11; screenshots in `.run-app/smoke/`):

  | # | Flow | Result | Evidence |
  |---|---|---|---|
  | auto | UI 30, .NET 11 (and hooks 9 on the merged tree) | ✅ | |
  | A1–A5 | Home, Library tabs, Community, Notebook, Settings | ✅ 0 problems per route (A3 item panel not in the default routes) | `evidence/snapshots/smoke/` |
  | G1 | Launch modded | ✅ Navigator / Skinmod / DOTnet loaded, `running: true` | `G1-main-menu.png` |
  | G2 | Main menu → Mods > | ✅ DOTnet, Skinmod | `G2-mods-list.png` |
  | G3 | Pause menu | ✅ Mods > row | `G3-pause.png` |
  | G4 | Skinmod: apply a skin | ✅ red test skin on the player; set back to vanilla | `G4-skin.png` |
  | G5 | DOTnet host (local relay) | ✅ Host Panel fits, no new exceptions | `G5-host-panel.png` |
  | G6 | Amplifier test in game | ✅ (2026-12-09 rerun) the editor's demo map saved locally with `amp.save`, launched with `game.testMap`: 35/35 objects, no errors | `G6-map.png` |
  | G7 | Close from the app | ✅ `game.running: false` | |

  The game ran with the loader from the earlier repair (same source as the committed DLLs; the app shows "ModApi differs"
  only because the rebuilt ModApi/Skins weren't re-committed). Log errors seen are vanilla (box loading, missing save files,
  `PlayerAbilityIndicatorController.SetupJumpAnim`).
