# 3. Fix DOTnet and Skinmod menu

- **Type:** bug
- **Area:** in-game (loader modules)
- **Branch:** `fix/dotnet-3-7` (shared with #4–#7: one committed Module.Net DLL) · **PR:** —
- **Status:** in progress: DOTnet panel + Mods list verified in game; Host Panel overflow coded (560 units tall; in-game check waits for the Steam test)

## Problem / goal

Backlog: "Fix DOTnet and Skinmod menu". No details in the report; first step is to check both menus in game from the
main menu (Mods >) and the pause menu (Esc) and record what is broken. Seen earlier (2026-12-08): the main menu's Mods
panel lists DOTnet and Skinmod but not Navigator.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| What is wrong with the menus? | Not sure, old report: check both in game (user, 2026-12-09) |
| Opened from where? | Both main menu → Mods and pause menu (Esc) (user, 2026-12-09) |
| OK to start a run (creates a save in the real game)? | Yes (user, 2026-12-09) |
| Scope after the in-game check? | DOTnet panel layout, pause Mods list over the Discord button, the green square (user, 2026-12-09) |

### Findings (in game, 2026-12-09, loader repaired to this branch's build)

| Check | Main menu → Mods | Pause → Mods | Evidence |
|---|---|---|---|
| Mods list | ok | panel runs over the Discord button (bottom right) | `3.4-before-pause-mods.png` |
| DOTnet panel | misaligned | same | `3.2-before-dotnet-panel.png`, `3.3-before-pause-dotnet.png` |
| DOTnet Refresh | — | works (outline on hover) | `3.6-after-refresh.png` |
| Skinmod panel | ok | ok | `3.5-before-skinmod.png`, `3.5-pair-skinmod.png` |
| Esc in a mod panel | — | closes the pause menu, same as vanilla Settings | `.run-app/old-evidence/3-dotnet-skinmod-menu/p9-esc.png` |
| Player.log | no exceptions | no exceptions | |

DOTnet panel: "Open lobbies" and "Refresh" sit on the list's top border; "Host" is bare text with no button frame;
the title and its underline are left of centre; an unlabelled green square sits at the top right; "Back" is pushed
to the bottom left. Navigator has no menu row by design (only DOTnet and Skinmod call `AddPanelRow`). Host was not
clicked (it would announce a lobby on the live relay).

## Scope added (2026-12-09)

- **Host Panel too tall:** at 1080p it runs off the top and bottom of the screen (title and Back cut off;
  `.backlog/items/4-dotnet-coop/evidence/l2-hostpanel.png`). Same fix family as the DOTnet panel (560 tall).
- Optional: the Mods list / Discord gap is ~10 px visible; raise `LinkGap` if more air is wanted.

## Acceptance criteria

- [ ] DOTnet panel, main menu and pause menu: title centred with its underline; "Open lobbies" and "Refresh" inside
      the list frame, not on its border; Host looks like a button, like Skinmod's Prev/Next; Back centred at the bottom
      like Skinmod's.
- [ ] The green square is explained (labelled or removed).
- [ ] The pause-menu Mods list doesn't cover the Discord button.
- [ ] Skinmod and vanilla panels unchanged; Refresh still works; no new log errors.
- [ ] Host Panel fits the screen at 1080p (title and Back visible).

## Root cause

- DOTnet's browse panel never called `PauseMenuHelper.NormalizePanelLayout` or set its size, unlike the Skinmod panel
  and DOTnet's own host panel, so it kept the cloned vanilla layout (title off-centre, Back bottom-left, rows on borders).
- The green square is the relay connection dot (green = connected), with no label.
- The pause-menu Mods side panel (`MenuPager`) is sized without regard to the `LinkOpener` buttons (Discord).

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 3.1 | build | ModApi + Module.Net rebuilt against the game | 0 warnings, 0 errors | ✅ | stage-loader output |
| 3.2 | in-game (regression) | Main menu → Mods → DOTnet | title centred + underline; status row (dot + "Online/Offline", Host button); list header + Refresh inside frame; Back centred | ✅ layout (2026-12-09); panel was 600 tall and reached the screen edge → cut to 560; re-check ✅ ~40 px clear top and bottom at 1080p | before `3.2-before-dotnet-panel.png`, after `3.2-pair-dotnet-panel.png`, re-check `3.2-after-dotnet-panel.png` |
| 3.3 | in-game (regression) | Pause → Mods → DOTnet | same as 3.2 | ✅ same as 3.2; re-check ✅ fits, clear of Discord | after `3.3-pair-pause-dotnet.png`, re-check `3.3-after-pause-dotnet.png` | before: `3.3-before-pause-dotnet.png` |
| 3.4 | in-game (regression) | Pause → Mods | list ends before the Discord button | ✅ no longer covers it, but frames touched → gap 10→24; re-check ✅ ~10 px visible gap (frame art overhangs the rect) | after `3.4-pair-pause-mods.png`, re-check `3.4-after-pause-mods.png` | before: `3.4-before-pause-mods.png` |
| 3.5 | in-game (neighbour) | Skinmod panel, both menus | unchanged | ✅ | `3.5-after-skinmod.png`, `3.5-pair-skinmod.png` | before: `3.5-before-skinmod.png`, `3.5-pair-skinmod.png` |
| 3.6 | in-game (neighbour) | DOTnet Refresh | still works; no new Player.log errors | ✅ Refresh ok; log exceptions all vanilla (save load, SetupJumpAnim) + Maps texture export (untouched module) | `3.6-after-refresh.png` | before: `3.6-after-refresh.png` |
| 3.7 | in-game (regression) | Pause → F4 → Host Panel at 1080p | whole panel on screen: title, mode/map/save rows, Start Playing and Back; picker Cancel inside the frame | ✅ | `evidence/3.7-before-host-panel.png`, `evidence/3.7-after-host-panel.png` |

Host is not clicked (it would announce a lobby on the live relay).

## Change notes

- **What changed:** `Dotnet/Menus.cs`: panel normalised to 720×560 with a fixed content width; status row with the
  connection dot labelled "Online/Offline" and Host as a framed button; list header + Refresh moved inside the list
  frame (Refresh framed); `CloneButton` gains `background`. `ModApi/MenuPager.cs`: `AvoidLinkButtons` narrows the
  pager panel so it ends before any overlapping `LinkOpener` button (min width 176).
- **Why / root cause:** see above.
- **User-visible effect:** tidy DOTnet panel; Mods list no longer covers Discord.
- **Risk / areas touched:** MenuPager is shared by every mod's panel list (only narrows when it overlaps a link button).
- **Loader DLLs re-staged:** yes (`Recharge.ModApi.dll`, `Recharge.Module.Net.dll`).
- **Not done / follow-ups:** 560 panel and Discord gap re-checked in game (2026-12-09). Visible Mods-list/Discord gap is ~10 px; raise `LinkGap` if more air wanted. New finding (2026-12-09, bot lobby): the Host Panel runs off the top and bottom of the screen at 1080p (title and Back cut off; `.backlog/items/4-dotnet-coop/evidence/l2-hostpanel.png`): not touched by this item. Panel sizes are fixed canvas units scaled by the game canvas; a fit-to-screen clamp in `PauseMenuHelper` could follow.

## Review and smoke

- Code review (branch, high, 2026-12-09):
  - **Fixed:** `MenuPager` cached link buttons once, active ones only, so if the first layout ran before Discord was
    shown the panel kept covering it. It now includes inactive buttons, searches again once a cached one is destroyed,
    and filters with `activeInHierarchy`.
  - Not changed (nit): on very narrow windows the 176 px minimum width can still overlap the button.
- Smoke test: ✅ with #3–#7 + #11 together, 2026-12-09 (G6 not run); table in `../7-dotnet-profile-pictures/README.md`.
