# 6. Fix DOTnet loading wrong ability indicators

- **Type:** bug
- **Area:** in-game (`Recharge.Module.Net`, `Dotnet/Ghosts.cs`)
- **Branch:** `fix/dotnet-3-7` (shared with #3–#5, #7) · **PR:** —
- **Status:** in progress: fixed in code; lobby test waits

## Problem / goal

Other players' ghosts show the wrong dash/jump indicators.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Test multiplayer how? | Do all fixes; multiplayer/lobby testing waits (user, 2026-12-09) |

## Root cause (from the code)

`MpGhostManager.Spawn` builds a ghost by cloning the **local** player's sprite (with its `Indicators` child) and the
jump-indicator template. When the local player uses a Skinmod indicator skin, `IndicatorSkinApplier` has added
`CustomSkinIndicator` overlay renderers and switched the vanilla renderers off (`forceRenderingOff`). The clones
carried both, so every ghost showed **your** indicator skin, and the vanilla dash/jump renderers that `SetIndicators`
toggles per peer stayed hidden.

## Fix

`ClearLocalIndicatorSkin(Transform)`: on the cloned `Indicators` and `JumpIndicators`, remove the
`CustomSkinIndicator` overlays (hidden at once, destroyed at frame end) and switch vanilla renderers back on. Ghosts
show vanilla indicators driven by each peer's own dash/jump state.

## Acceptance criteria

- [x] Ghost indicators no longer copy the local player's indicator skin.
- [ ] Two clients, local player with an indicator skin: peer's ghost shows vanilla indicators matching the peer's
      dashes/jumps (waits).
- [ ] Local player's own indicators unchanged.

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 6.1 | build | Module.Net rebuilt against the game | 0 warnings, 0 errors | ✅ | stage-loader output |
| 6.2 | in-game (regression) | you use an indicator skin; peer joins | peer's ghost: vanilla indicators | ✅ 2026-12-09 bot lobby: local skin with green dash/doublejump.png; bot ghost shows vanilla dot + wing, vanilla body | `6.2-after-indicators.png` |
| 6.3 | in-game (neighbour) | same | your own indicators keep your skin | ✅ 2026-12-09: co-op round gives dash/double jump; your indicators keep IndTest's green squares | `evidence/6.3-after-own-indicators.png` |
| 6.4 | in-game (edge) | peer dashes/jumps | ghost indicators follow the peer's counts | ✅ counts 1/1 → shown, 0/0 → gone | `6.2-after-indicators.png`, `6.4-after-indicators-zero.png` |

## Change notes

- **What changed:** `Dotnet/Ghosts.cs`: `ClearLocalIndicatorSkin`, called after cloning indicators in `Spawn`.
- **Why / root cause:** see above.
- **User-visible effect:** peers' ghosts stop showing your indicator skin.
- **Risk / areas touched:** ghost spawn only.
- **Loader DLLs re-staged:** yes (`Recharge.Module.Net.dll`).
- **Not done / follow-ups:** showing each peer's **own** indicator skin needs the skin bridge to carry indicator
  skins (feature); ghost indicator count may be capped by the local player's indicator count (unverified).

## Review and smoke

- Code review (branch, high, 2026-12-09): no findings for this item.
- Smoke test: ✅ with #3–#7 + #11 together, 2026-12-09 (G6 not run); table in `../7-dotnet-profile-pictures/README.md`.
