# 45. Pause → Mods panel should be the same size as the pause panel

- **Type:** bug
- **Area:** in-game
- **Branch:** `fix/44-45-glow-mods-panel` · **PR:** —
- **Status:** in progress

## Problem / goal

In the pause menu, Mods opens a side panel that matches the pause frame's height but is narrower (capped at 320 and
narrowed to dodge the Discord button). Screenshot from the user, 2026-12-10.

## Acceptance criteria

- [ ] Pause menu: Mods panel is as wide and tall as the pause frame
- [ ] The pair (pause frame + panel) sits centred, not overlapping the Discord/link buttons
- [ ] Closing the panel (Mods <, Esc, resume, opening a mod) puts the pause menu back in the centre
- [ ] Title menu and the map picker side list unchanged

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 45.1 | in-game (regression) | in world, Esc → Mods | panel same size as frame, pair centred | ⏳ | |
| 45.2 | in-game | Mods < / Esc / resume and reopen pause | pause menu centred again | ⏳ | |
| 45.3 | in-game (neighbour) | title screen → Mods | as before | ⏳ | |
| 45.4 | in-game | open a mod row (Skinmod) then back | menu returns, pair still centred | ⏳ | |
| 45.5 | in-game (edge) | small window | panel stays on screen | ⏳ | |

## Change notes

- **What changed:** `MenuPager.Layout`: pause menu panel width = frame width; `CentrePair` shifts the pause menu left so
  the pair is centred (tracked in `_pairShift`, undone on hide, refit, collapse and disable).
- **Loader DLLs re-staged:** yes (ModApi)
