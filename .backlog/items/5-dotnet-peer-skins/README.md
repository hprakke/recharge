# 5. Fix DOTnet skins not loading and rendering unless the skin is downloaded

- **Type:** bug (part fix) + design question
- **Area:** in-game (`Recharge.Module.Skins` `SkinController`, `Recharge.ModApi` `SkinGhostBridge`, Net ghosts)
- **Branch:** `fix/dotnet-3-7` (shared with #3, #4, #6, #7) · **PR:** —
- **Status:** in progress: rescan + hint verified in a bot lobby; all-black missing-skin body coded (in-game check waits for the Steam test)

## Problem / goal

A peer's custom skin shows on their ghost only if the same skin is installed on your machine. Context: a23f0ad
(Juke) fixed sheet detection in the same load path; not this bug.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Test multiplayer how? | Do all fixes; multiplayer/lobby testing waits (user, 2026-12-09) |
| Should the game download a peer's skin it doesn't have? | B: hint on the nameplate now; auto-download (A) later as its own item (user, 2026-12-09) |

## How it works today (from the code)

Each player sends their skin **folder name**. `MpGhostSkinner.LateUpdate` asks `SkinGhostBridge.HasSkin(folder)`;
if true it maps each vanilla frame into that skin, otherwise the ghost stays vanilla. `SkinController.HasSkin` only
looked at the list loaded at start, which was rescanned only when you applied a skin or opened the Skinmod panel.

Two separate causes:

1. **Skin not installed:** by design nothing downloads it, so the ghost stays vanilla. This is the "unless the skin
   is downloaded" in the title.
2. **Skin added to the folder while the game runs** (by hand: the app refuses installs while IGTAP runs): still vanilla until
   the Skinmod panel is opened, because nothing rescans. **Fixed here.**

## Fix (cause 2)

`SkinController.HasSkin`: on a miss, rescan the skins folder, at most once every 5 s. `Rescan` keeps the current
skin and reuses already-loaded entries, so it's a directory listing plus loading only new folders.

## Proposal (cause 1), needs a decision

Peers send folder names only; there's no hub id. Options:

- **A. Send the hub skin id with the skin state; the game asks the app over Recharge.Link to install it**, then the
  rescan above picks it up. Needs: a skin id in the Net state, a Link command in the app, a consent setting
  ("download other players' skins"). Bigger change, touches app + loader + protocol.
- **B. Show a hint on the ghost/nameplate** ("skin: Foo, not installed") with no download. Small.
- **C. Leave it** (current behaviour, documented).

Recommendation: B now, A as a separate feature item.

## Scope added (user, 2026-12-09)

- A peer whose skin isn't installed is drawn in a forced **all-black skin** (instead of vanilla), so a missing skin is
  obvious. Open: keep the grey "skin not installed: <name>" line with it, or drop it (decide when implementing).

## Acceptance criteria

- [x] A skin added to the folder by hand while the game runs shows on a peer's ghost within ~5 s, without opening the Skinmod panel.
- [ ] Two clients: verified in a lobby (waits).
- [x] Decision on cause 1 recorded (B).
- [x] Ghost of a peer whose skin isn't installed shows "skin not installed: <folder>" under the name (`Ghosts.cs` `UpdateSkinHint`; plain text, folder cut to 24 chars). Lobby check waits.
- [ ] Peer with a missing skin: ghost uses the all-black skin; once the skin is installed it switches to it (≤ 5 s). (coded: `Ghosts.cs` `BodyColor` draws the body black, keeping the opacity pref, while `SkinMissing`; the hint stays)

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 5.1 | build | Skins module rebuilt against the game | 0 warnings, 0 errors | ✅ | stage-loader output |
| 5.2 | in-game (regression) | peer uses skin X; X installed locally after joining | ghost shows X within ~5 s | ✅ 2026-12-09 bot lobby: red test skin installed mid-lobby, ghost wore it within 7 s, hint gone | `5.2-after-installed.png` |
| 5.3 | in-game (neighbour) | own skin applied, Skinmod Prev/Next | unchanged; current skin kept across rescans | ✅ 2026-12-09: IndTest kept through 15 s of rescans and Prev/Next | `evidence/5.3-after-skin-kept.png` |
| 5.5 | in-game (regression, B) | peer wears skin X, not installed | grey "skin not installed: X" under the name; disappears once X is installed | ✅ 2026-12-09 bot lobby | `5.5-after-hint.png` |
| 5.4 | in-game (edge) | peer's skin never installed | ghost all black; rescans ≤ 1 per 5 s; no log errors | ✅ 2026-12-09: black + hint, no skin errors in Player.log (the ≤ 1 per 5 s rate is from the code, not measured) | `evidence/5.4-after-never-installed.png` |
| 5.6 | in-game (regression) | bot `--skin=MissingSkin` | ghost body all black (silhouette) + hint; install the folder → skin + normal colours ≤ 5 s | ✅ black + hint (install half covered by 5.2) | `evidence/5.6-after-missing-skin.png` |
| 5.7 | in-game (edge) | Skinmod panel open; a skin folder is added (a ghost's rescan picks it up) | panel redraws; clicking a row selects the skin it shows | ✅ 2026-12-09: LateSkin added with the panel open → panel redrew; clicking the moved NotInstalledSkin row selected NotInstalledSkin | `evidence/5.7-after-panel-redraw.png`, `evidence/5.7-after-click-selects.png` |

**Lobby test setup (2026-12-09):** local relay + `tools/shadow-bot.js ... --skin=<folder>` (verify-in-game skill, Multiplayer). Bot wears a folder you don't have → 5.5; copy that folder into Skins mid-lobby → 5.2; bot without `--skin` → no hint. Bot side checked without the game: the relay passes `skin` to other clients.


## Change notes

- **What changed:** `SkinController.HasSkin` rescans on a miss (rate-limited).
- **Why / root cause:** see above.
- **User-visible effect:** a peer's skin appears once installed, without reopening Skinmod.
- **Risk / areas touched:** a directory listing ≤ every 5 s while a peer's skin is missing; skin problems logged once;
  a failed folder read keeps the loaded skins.
- **Loader DLLs re-staged:** yes (`Recharge.Module.Skins.dll`).
- **Not done / follow-ups:** cause 1 decision; lobby tests.

## Review and smoke

- Code review (branch, high, 2026-12-09, second pass): **fixed** a rescan from a ghost's `HasSkin` could shift the
  skin list under an open Skinmod panel, so a click selected the wrong skin. `SkinController.ListVersion` bumps on
  each rescan and the panel redraws on it.

- Code review (branch, high, 2026-12-09):
  - **Fixed:** a failed skins-folder read during an automatic rescan cleared the list and dropped the player's own
    skin to vanilla. The folder is now listed before the old list is replaced.
  - **Fixed:** rescans every 5 s repeated the "no image file" warning and image-load errors; each is now logged once.
  - **Corrected claim:** the app refuses skin installs while IGTAP runs (`LibraryService.Guard`), so the rescan only
    helps skins added by hand mid-session. The real fix for this item is the cause-1 decision.
- Smoke test: ✅ with #3–#7 + #11 together, 2026-12-09 (G6 not run); table in `../7-dotnet-profile-pictures/README.md`.
