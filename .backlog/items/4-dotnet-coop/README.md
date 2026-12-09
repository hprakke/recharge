# 4. Fix DOTnet co-op

- **Type:** bug
- **Area:** in-game (`Recharge.Module.Net`, `Dotnet/CoopMode.cs`)
- **Branch:** `fix/dotnet-3-7` (shared with #3, #5–#7) · **PR:** —
- **Status:** shipped with known open bug: 4.3 (a co-op round's abilities stay after the round) is **unfixed**; 4.2, 4.4, 4.6, 4.7 not run

## Problem / goal

Backlog: "Fix DOTnet co-op". No details. With no repro yet, co-op was reviewed in the code for faults that are
clear from the code alone.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Test multiplayer how? | Do all fixes; multiplayer/lobby testing waits (user, 2026-12-09) |
| Live services? | Local testing only; the Steam game only with the user present (user, 2026-12-09) |
| What goes wrong in co-op? | **Open:** ask the user / reporter for symptoms |

## Root cause found (from the code and the game's IL)

`CoopManager.RefreshSceneReferences` runs whenever the local player object is recreated (map load, base/B-side
scene change). To rebuild scene state it calls `ModeSaveFile.Restore(realSave)` → `Movement.load(realSave)`, which
(checked in the game's IL) sets `globalStats.currencyLookup`, `globalStats.globalUpgradeDict`, `maxAirDashes` and
`maxAirJumps` from the player's **real** save. Refresh then re-applies abilities and per-course upgrades from
the co-op baseline, but not currency, global upgrades or air dash/jump counts. Effects:

- the player's real-save money and global upgrades replace the co-op economy mid-round;
- on the host, the next delta broadcasts that as the authoritative `currencyAbs` → every guest gets the host's
  real-save money; the global-upgrade jump goes out as an additive delta to everyone;
- extra air dashes/jumps from the real save carry into co-op.

## Found in the bot lobby (2026-12-09): a co-op round can't start

Hosting on the local relay with a ready bot, the Host Panel in Co-op mode shows "You: Waiting" forever and
Start Playing stays disabled. The host sends `ready` (the bot sees it, `evidence/coop-bot.log`) and the relay echoes
it to every member, but `NetClient` drops game messages from its own id (`if (g.From == LocalPlayerId) break; // own
echo`, since 5cbdd97), while `HostPanelController` only learns its own ready state from that echo
(`_readyStates[from]` in `OnGameMessage`). Player.log: 0 `recv game_msg from=<own id>`. So `AllReady` is never true
for anyone: co-op can never start. Likely the reporter's actual symptom. Evidence: `4.4-before-host-ready.png`, `4.4-before-host-ready.png`.

**Ready fix (2026-12-09):** `HostPanelController.SendAndApply` applies our own `ready` and `start` locally as it sends
them. Verified: host panel shows "You: Ready" and Start Playing is enabled (`4.4-after-host-ready.png`, `4.4-after-host-ready.png`); the
round starts (bot receives `start`, roundId 1).

**Next failures, once a round starts (pre-existing, not yet fixed; `evidence/Player-coop-start.log`):**
1. `CoopManager.DisableClones` NRE (`CoopMode.cs:229`).
2. `CoopManager.Begin` fails: `courseScript.UpdateReward` → KeyNotFound `cashPerLoop`, from `ScaleBaseRewards`
   (`CoopMode.cs:217`). `ModeSaveFile.Save` → `courseScript.save` → KeyNotFound `GLOBAL`. Suspect: `_courses` includes
   the Maps module's `RechargeMaps_AssetTemplates/courseScript_Template`, whose dictionaries are empty.
3. The game then loads the main menu and stays there; `CoopManager.Tick` throws every frame at
   `_realSaveloader?.CancelInvoke` (`?.` on a destroyed Unity object, `CoopMode.cs:275`).

**Round-start fixes (2026-12-09, coded, not yet run in game):**
1. `CoopManager.SceneObjects<T>()` skips objects outside the loaded scene (DontDestroyOnLoad, the Maps module's
   `RechargeMaps_AssetTemplates`), used for courses and clones: fixes the KeyNotFound in `ScaleBaseRewards` /
   `courseScript.save`.
2. `DisableClones` skips destroyed clones (the NRE).
3. `_realSaveloader?.CancelInvoke` → explicit `!= null` (Unity's `?.` ignores destroyed objects).
4. Stuck on the title screen: starting a base/B-side round from inside a world goes through the title screen;
   `TryApplyPendingSceneChange` now asks to re-enter the round's world from there (`RequestEnterWorld(leaving)`,
   which waits for the old world scene to unload before deciding).

**Review fixes (2026-12-09):**
- A host that had earlier applied another host's round N would send its own start N and drop it as a repeat
  (`SendAndApply` → `OnGameMessage` dedupe). The dedupe is now keyed by sender + round id, and a host numbers its
  round past any it applied.
- Omni-dash leaked back after a scene reload (the real-save `Movement.load` turns it on; nothing restored it).
  `CaptureLiveEconomy`/`RestoreLiveEconomy` now carry `omniDashUnlocked`.
- The re-enter-world request could cancel itself if the old world was still loaded after 3 s (see 4 above).

## Fix

`CoopManager` keeps a snapshot of the live co-op currency, global upgrades and air dash/jump counts (taken on
`Begin` and every `Tick`), and `RefreshSceneReferences` writes it back right after the real-save restore. Refresh
runs before `Tick` in the same `Update`, so the snapshot is always the pre-reload state.

## Other observations (not changed; need a repro to judge)

- `ResetEconomyToZero` didn't reset `omniDashUnlocked`, `maxAirDashes` or `maxAirJumps`: a fresh co-op save started
  with the real save's omni-dash and dash/jump counts. **Now reset** (user, 2026-12-09); unlocking dash/double jump
  raises the counts to 1.
- Guest earn/spend not yet forwarded at the moment of a reload (< 0.25 s) is kept (pending = live − baseline);
  nothing lost.
- Zip-mover sync is marked experimental in the code.

## Scope added (2026-12-09)

Co-op must actually start and play: the three failures listed under "Next failures, once a round starts" are part of
#4 (DisableClones NRE; Begin/save failing on the Maps template course; stuck at the main menu with `Tick` throwing on a
destroyed `Saveloader`). The ready fix (`SendAndApply`) and the omni-dash/air-count reset are already in.

## Acceptance criteria

- [x] After a scene/map reload in co-op, currency, global upgrades and air dash/jump counts stay at co-op values.
- [ ] Two clients: host and guest money stay equal across a map load; neither picks up real-save money (waits).
- [ ] Ending the round restores the real save (unchanged behaviour).
- [ ] Host + bot: Start Playing in Co-op enters the world in a fresh co-op save; no exceptions in Player.log.
- [ ] Guest Ready toggle shows "You: Ready".

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 4.1 | build | Module.Net rebuilt against the game | 0 warnings, 0 errors | ✅ | stage-loader output |
| 4.2 | in-game (regression) | co-op round, real save has more money than co-op; load a map | money stays at co-op value on both clients | ⏳ waits (lobby) | |
| 4.3 | in-game (neighbour) | end the round | real-save money and abilities back | ❌ 2026-12-09: money back (0w) but dash/wall jump/double jump stay on and get autosaved into the live save (see Found in testing) | `evidence/4.3-before-round-end.png`, `evidence/4.3-after-round-end.png`, `evidence/4.3-after-saves.txt` |

**Lobby test setup (2026-12-09):** local relay + `tools/shadow-bot.js` (it readies and reports all abilities); the user's game hosts via `game.intent lobby.host` with `relay: '127.0.0.1:7777'` and starts a co-op round. Reload trigger: `HostPanelController.Update` calls `RefreshSceneReferences` whenever the Player object is recreated (scene load: map load, base/B-side switch, or leaving to the main menu and back into a save, if the round survives that; check which on test day).

| 4.4 | in-game (edge) | guest buys an upgrade just before a map load | purchase kept, host banks it | ⏳ waits | |
| 4.5 | in-game (regression) | host + ready bot, Co-op, Start Playing from inside a world | round starts: world entered in a fresh co-op save; no NRE/KeyNotFound in Player.log | ✅ (a vanilla `clonesLoD.OnTriggerExit2D` NRE can still log while clones are disabled: harmless, not ours) | `evidence/4.5-after-round-start.png`, `evidence/4.5-after-guest-earn.png` |
| 4.6 | in-game (regression) | real save has omni-dash; co-op round; scene reload | omni-dash stays off for the round; back on after the round | ⏳ not run (needs a save with omni-dash) | |
| 4.7 | in-game (edge) | join the bot's round, leave, host your own and start | your own round starts for you too (not dropped as a repeat) | ⏳ Steam test (needs a bot host mode or a 2nd client) | |

### Regression proof

Can't be unit-tested (game types). Before/after needs a 2-client lobby: 4.2 on the base build shows the money jump
in `Player.log`/HUD; with the fix it doesn't.

## Found in testing (2026-12-09): a co-op round's abilities stay after the round — UNFIXED

Host + co-op bot, Base Game Savegame-1 (no abilities). Round with dash/wall jump/double jump on, guest earned 500. Leaving
the lobby ends the round: money returns to 0w, but the abilities stay on, and the game's autosave (re-enabled by
`CoopManager.End`) writes them into the live `/Savedata`. The Savegame-1 slot in `SaveFiles` was not touched (still
no abilities, written 23:16); `/Savedata` was put back from it after the test (copy of the bad one kept in
`LocalLow/.../RechargeTestBackup-20261209-2321`).

- `End` restores by `Movement.load("/Savedata")`, and `Movement.load` does reset the unlock flags (game IL), so
  `/Savedata` must already have held the abilities when the round ended.
- Co-op cancels the Saveloader's timed `autosave`/`manualSave` only. `pauseMenuScript.changeScene` calls
  `Saveloader.manualSave` directly (game IL), and the round start changes scene, so a native save can write the
  round's state over `/Savedata`. Not yet traced which save did it, or whether the pre-round Normal-mode ability
  toggles in the lobby are applied to the real player first.
- Not changed by this branch (`End`/`ModeSaveFile` are upstream), but this branch's ready fix is what makes a co-op
  round reachable at all, so it would now reach players.

## Change notes

- **What changed:** `Dotnet/CoopMode.cs`: `CaptureLiveEconomy` / `RestoreLiveEconomy`; called from `Begin`, `Tick`,
  `RefreshSceneReferences`, `HandleMessage`.
- **Why / root cause:** see above.
- **User-visible effect:** co-op money and upgrades no longer switch to a player's own save after a map/scene load.
- **Risk / areas touched:** co-op only; Normal and Hide & Seek untouched.
- **Loader DLLs re-staged:** yes (`Recharge.Module.Net.dll`).
- **Not done / follow-ups:** symptoms from the reporter; omni-dash/dash-count reset question; lobby tests.

## Review and smoke

- Code review (branch, high, 2026-12-09):
  - **Fixed:** a peer delta applied after this frame's `Tick` wasn't in the live snapshot, so a reload in the next
    frame reverted it and rebroadcast the revert. `HandleMessage` now refreshes the snapshot too (only while the
    current `Movement` is alive, so a message arriving between scene load and Refresh can't capture real-save values).
  - **Checked, no change:** "Movement.load may run after Refresh". The IL shows `Saveloader.Awake` loads every
    `SaveableObject` synchronously at scene load, before any `Update`, so Refresh always runs after it.
  - Known edge (not changed): a peer message applied in the exact frame between scene load and Refresh is lost
    locally; the next 3 s `coopSync` restores it.
- Smoke test: ✅ with #3–#7 + #11 together, 2026-12-09 (G6 not run); table in `../7-dotnet-profile-pictures/README.md`.
