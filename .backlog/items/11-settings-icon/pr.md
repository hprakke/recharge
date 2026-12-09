## Backlog item

#11 — Settings icon is weirdly shaped (`.backlog/backlog.md`, record: `.backlog/items/11-settings-icon/README.md`)

## Change notes

- **What changed:** Redrew the `settings` icon in `next/src/Recharge.App/ui-src/icons.ts`: 6 teeth, tips on radius 8.5 and roots on radius 6.2 around the centre, plus a radius-2.5 hub. Added `tests/ui/icons.test.mjs`, which measures icon geometry.
- **Why / root cause:** The icon was the stock Feather gear, drawn edge to edge (1–23 of the 24-unit box). The rest of this set keeps a 3.5-unit inset, so the gear looked bigger and heavier, and its 8 small teeth merged at 14–20 px.
- **User-visible effect:** A smaller, cleaner gear that matches the other sidebar icons: in the sidebar, the Messages server settings button and the edit-category button.
- **Risk / areas touched:** One SVG path, no logic.
- **Not done / follow-ups:** Eight other icons are also drawn past the inset box: library (to x 23.5), lobbies, amplifier, bell, sparkles, alert, shield and github. They're listed in the test's `KNOWN_OUTSIDE`; worth a separate item.
- **Loader DLLs re-staged?** Not applicable (no Recharge.Loader*/ModApi/Module.* change).

## Test cases

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 11.1 | unit (regression) | Draw the `settings` icon, measure its geometry | Inside 3–21 (stock gear: 1–23) | ✅ fail → pass | `tests/ui/icons.test.mjs` |
| 11.2 | unit (neighbour) | Measure every other icon | Inside 3–21, except an explicit known list | ✅ pass | `tests/ui/icons.test.mjs` |
| 11.3 | unit | Read the `settings` SVG attributes | stroke 2, round caps/joins, currentColor, no fill | ✅ pass | `tests/ui/icons.test.mjs` |
| 11.4 | visual | ui-snapshot before → after, 10 default routes | Only the gear changes; nav + behaviour identical | ✅ 233 px per route (the gear) | table below |
| 11.5 | integration | Zoomed screenshots at 20, 16 and 14 px | Clean teeth, same weight as neighbours | ✅ | screenshots below |
| 11.6 | integration | Click Settings in the sidebar | Opens `#/settings`, active highlight | ✅ | |

### Regression proof

Base (stock gear):

```
✖ 11.1 settings gear sits inside the same inset box as the other icons
  AssertionError [ERR_ASSERTION]: settings spans 1,1 - 23,23; expected inside 3-21
✔ 11.2 every other icon stays inside the inset box (except the known list)
✔ 11.3 settings icon uses the shared line style
```

With the fix: 3/3 pass. Full suites: UI 11/11, .NET 11/11.

### UI snapshot diff (before → after)

`ui-snapshot capture before` on the base, `capture after --replay before` with the fix (media masked, hub data replayed):

| Route | Visual | Navigation | Behaviour |
|---|---|---|---|
| community, home, library ×4, notebook, settings ×3 | minor (233 px): the gear | unchanged | unchanged |

<!-- attach: evidence/i11-before-zoom.png, evidence/i11-after-zoom.png, evidence/i11-after-zoom14.png -->

### Smoke test

App flows A1–A5 (default snapshot routes): pass, no new failed calls or JS errors. No in-game part (UI-only change).

## How to verify

```
node next/tools/build-ui.mjs && node --test tests/ui/
dotnet test tests/dotnet/Recharge.Tests
```

Then launch the app and compare the gear at the bottom of the sidebar with the icons above it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
