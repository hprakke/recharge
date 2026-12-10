# 44. In-game name glow is a hard outline; use TMP's soft underlay

- **Type:** bug
- **Area:** in-game
- **Branch:** `fix/44-45-glow-mods-panel` · **PR:** —
- **Status:** in progress

## Problem / goal

A name with the Glow effect shows a faint hard pink outline round every letter in game (chat: TMP outline; nameplate:
8 offset TextMesh copies), unlike the app's soft glow. Reported 2026-12-10 with screenshots (user's identity: glow,
#FF4FD8 → #4DD8FF gradient).

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Which renderer? | "use that text renderer": TMP's underlay (user, 2026-12-10) |
| Nameplate too, or chat only? | Both (same look everywhere) |

## Acceptance criteria

- [ ] Glow names (chat, lobby panel, nameplate) have a soft halo in the glow colour, no hard edge
- [ ] Outline stays a crisp outline; pixel shadow is a hard offset shadow (now also in chat)
- [ ] Names without effects look as before (chat HUD keeps its black outline)
- [ ] Effects share one material per combination (no material per chat row)

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 44.1 | in-game (regression) | bot with `--fx=glow` in lobby; look at chat line + nameplate | soft halo, no hard outline | ⏳ | |
| 44.2 | in-game | bot `--fx=outline`, then `--fx=pixel` | crisp outline; offset shadow | ⏳ | |
| 44.3 | in-game (neighbour) | bot with no fx; your own plain chat line | unchanged from before | ⏳ | |
| 44.4 | in-game | lobby panel chat (pixel font) with a glow name | halo, text not clipped | ⏳ | |

## Change notes

- **What changed:** `MpNameFx.ApplyTmpFx` (MpLook.cs) sets glow/pixel as TMP underlay and outline as TMP outline on a
  cached material per effect set; chat rows and the nameplate both use it. Nameplate moved from TextMesh (+8 copies) to
  TextMeshPro (#47).
- **Loader DLLs re-staged:** yes (Module.Net)
- **Not done / follow-ups:** glow + pixel together: one underlay per material, glow wins.
