# 47. Nameplate picture: frame should mask the picture, picture inline right of the name, readable name

- **Type:** bug
- **Area:** in-game
- **Branch:** `fix/44-45-glow-mods-panel` · **PR:** —
- **Status:** in progress

## Problem / goal

User, 2026-12-10, with screenshots of Nova (squircle, spinning gradient frame, shimmer+glow name): "the crop on the
profile picture is too small, the frame should act like a mask instead of having a set internal image size, username
is quite hard to read, profile picture should sit inline on the right of the username, like in chat."
Also seen: a spinning frame rotated the whole ring sprite, so squircle/hex corners swung out.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Picture left (as chat) or right of the name? | "inline on the right of the username" (user, 2026-12-10). Chat keeps its picture on the left — confirm |

## Acceptance criteria

- [ ] Picture fills the whole avatar shape; the frame band is drawn over its edge (nameplate and chat)
- [ ] Spinning frames turn their colours inside a fixed shape
- [ ] Nameplate: [name][picture] on one line, centred above the player
- [ ] Names readable on light backgrounds (thin dark edge)
- [ ] Players without a picture: name centred alone

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 47.1 | in-game (regression) | Nova (squircle, spinning gradient frame) in lobby | picture fills squircle, frame over edge, corners fixed while spinning | ⏳ | |
| 47.2 | in-game | look at Nova's nameplate | name then picture on one line, centred | ⏳ | |
| 47.3 | in-game | light background behind the name | name readable | ⏳ | |
| 47.4 | in-game (neighbour) | bot without avatar | name centred, no picture | ⏳ | |
| 47.5 | in-game | chat line from Nova | same picture+frame art, row height unchanged | ⏳ | |

## Change notes

- **What changed:** `MpAvatarArt.Avatar` bakes picture + frame (+ gap) into one sprite, spin as 60 cached colour steps;
  replaces Face/Ring/FaceFraction/SpinAngle. Nameplate: TextMeshPro name with `LayoutNameplate`, one picture sprite.
- **Loader DLLs re-staged:** yes (Module.Net)
- **Not done / follow-ups:** the app's picture crop (zoom/position) isn't sent to the game; the game centre-crops.

## Update 2026-12-10
- Picture moved left of the name (nameplate), matching chat.
- Name text matched to the app: no forced dark outline (it ate into the letters), bold, glow = soft underlay in glow colour; names without glow get a soft dark shadow outside the letters.
- Host panel roster now uses chat rows (picture, gradient, effects); own line shows your name instead of "You".
