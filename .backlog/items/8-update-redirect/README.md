# 8. Update redirect (mods, skins, maps) only goes to maps updates, not the relevant one

- **Type:** bug
- **Area:** app UI
- **Branch:** `fix/8-update-redirect` · **PR:** — (no code change: fixed upstream)
- **Status:** shipped upstream in `df38cd1`; verified 2026-12-09

## Problem / goal

From the user report: following an update link for a mod or skin opened the Library's map updates.

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Where do you click when it goes wrong? | Not sure; an old report, so check it still happens (user, 2026-12-09) |
| Test data? | Fake outdated installs in the isolated data, not the real install (user, 2026-12-09) |
| No code change needed: keep the branch? | Yes, keep it as the record of the fix (user, 2026-12-09) |

## Acceptance criteria

- [x] Every update entry point opens the updated item's own kind, not Maps.

## Root cause and history

- `5cbdd97` (2026-11-01) added Home's "See all updates" button with `href="#/library?mode=updates"`. The link has no
  `kind`, so the Library opened its default tab, Maps, whatever was being updated.
- `df38cd1` (2026-11-19, "Home Update-all + single-row") replaced it with "Update all", which updates in place
  (`home.ts`: *"no menu change (the old 'See all updates' always wrong-footed to Maps)"*).
- No `mode=updates` / `view=updates` link is left in `next/src/Recharge.App/ui-src` or the old `app/src`.

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 8.1 | integration | Outdated mod, skin, map and background installed (faked); Home's Updates card | One row per item, each linking to `#/library/item/<its kind>/<id>` | ✅ | `fake-updates.js` output |
| 8.2 | integration | Click each row | Opens that item on its own tab (Mods / Skins / Maps / Backgrounds) | ✅ all four | `evidence/i8-mod.png` |
| 8.3 | static | Search for kind-less update links | None left | ✅ | `grep -rn "mode=updates\|view=updates"` |

### How to reproduce the setup

`fake-updates.js`, with the app running (`tools/run-app.ps1`, isolated data):

```
node tools/devtools.js eval "$(cat .backlog/items/8-update-redirect/fake-updates.js)"
```

It wraps `window.recharge.call` in the open page only. `library.installed` returns one outdated install per kind,
matched to real hub items, and `library.update`/`install`/`remove` are blocked. Nothing touches the game folder.
A page reload undoes it. The hub ids are from 2026-12-09; replace them if those items disappear.

## Change notes

- **What changed:** nothing in code. Verified the upstream fix and recorded it.
- **Not done / follow-ups:** found #43: skin and background rows in Home's Updates card read "? → 1.0.0".

## Review and smoke

- n/a (no code change)
