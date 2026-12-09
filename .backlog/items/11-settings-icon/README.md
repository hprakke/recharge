# 11. Settings icon is weirdly shaped

- **Type:** bug
- **Area:** app UI
- **Branch:** `fix/11-settings-icon`; shipped with `fix/dotnet-3-7` (same change, 686463b) · **PR:** —
- **Status:** in progress (fix done and verified; full smoke test before the PR)

## Problem / goal

The settings gear (`ui-src/icons.ts`, `settings`) is the stock Feather gear path. It spans 1–23 of the 24-unit
viewBox, while the sidebar icons around it are inset to about 3.5–20.5. Next to them it looks oversized, and its 8
rounded teeth blur into lumps at 20 px. With stroke width 2, the outer edge touches the viewBox.

Used in three places, all through the one shared definition: the sidebar Settings link (20 px), the Messages server
settings button (16 px) and the edit-category button (14 px).

## Questions and answers

| Question | Answer (who, date) |
|---|---|
| Is the problem the size and lumpy shape next to the other icons? | Yes, size and shape (user, 2026-12-08) |
| Can the fix change all 3 places that use the icon (sidebar, server settings, edit category)? | Yes, all 3 (user, 2026-12-08) |
| Which branch? | `fix/11-settings-icon` off `dev-harness` (user, 2026-12-08) |

## Acceptance criteria

- [x] The gear fits the same inset box as the other icons: all geometry inside 3–21 (now 4–20 × 3.5–20.5).
- [x] Clean, readable teeth at 20, 16 and 14 px, in the same line style (stroke 2, round caps and joins, currentColor).
- [x] Still reads as a settings gear; nothing else in the sidebar or Messages changes.

## Test cases

Visuals, navigation and behaviour are judged together.

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 11.1 | unit (regression) | Draw the `settings` icon, measure its geometry | Inside 3–21 (stock gear: 1–23) | ✅ fail → pass | `tests/ui/icons.test.mjs`; `evidence/regression-before.txt`, `-after.txt` |
| 11.2 | unit (neighbour) | Measure every other icon | Inside 3–21, except an explicit known list | ✅ pass | `tests/ui/icons.test.mjs` |
| 11.3 | unit | Read the `settings` SVG attributes | stroke 2, round caps/joins, currentColor, no fill | ✅ pass | `tests/ui/icons.test.mjs` |
| 11.4 | visual | ui-snapshot before → after (replayed), 10 default routes incl. settings | Only the gear changes; nav + behaviour identical | ✅ 233 px on every route (the gear), nav/behaviour unchanged | `evidence/snapshots/diff-before-after.md` |
| 11.5 | integration | Zoomed screenshots at 20 px (sidebar), 16 and 14 px (rendered beside home/community/notebook) | Clean teeth, same weight as neighbours | ✅ readable at all three | `evidence/i11-before-zoom.png`, `i11-after-zoom.png`, `i11-after-zoom14.png` |
| 11.6 | integration | Click Settings in the sidebar | Opens `#/settings`, active highlight | ✅ `#/settings`, `nav-item is-active` | `evidence/i11-after.png` |

### Regression proof

`node --test tests/ui/icons.test.mjs`, base (stock gear):

```
✖ 11.1 settings gear sits inside the same inset box as the other icons
  AssertionError [ERR_ASSERTION]: settings spans 1,1 - 23,23; expected inside 3-21
✔ 11.2 every other icon stays inside the inset box (except the known list)
✔ 11.3 settings icon uses the shared line style
```

With the fix: 3/3 pass. Full suites: UI 11/11, .NET 11/11.

### UI snapshot diff / in-game evidence

`capture before --item 11` on the base, `capture after --item 11 --replay before` with the fix, media masked:

| Route | Visual | Navigation | Behaviour |
|---|---|---|---|
| community, home, library ×4, notebook, settings ×3 | minor (233 px): the gear | unchanged | unchanged |

Problems listed per route (not-logged-in errors) are the same in before and after. No in-game part.

## Change notes

- **What changed:** Redrew the `settings` icon in `next/src/Recharge.App/ui-src/icons.ts`: 6 teeth, tips on radius
  8.5 and roots on radius 6.2 around the centre, plus a radius-2.5 hub. Added `tests/ui/icons.test.mjs`, which measures
  icon geometry, including SVG arcs and curves.
- **Why / root cause:** The icon was the stock Feather gear, drawn edge to edge (1–23) for a different icon set. This
  set keeps a 3.5-unit inset, so the gear looked bigger and heavier, and its 8 small teeth merged at 14–20 px.
- **User-visible effect:** A smaller, cleaner gear that matches the other sidebar icons. It changes in the sidebar,
  the Messages server settings button and the edit-category button.
- **Risk / areas touched:** One SVG path; no logic. All users of `icon('settings')` change.
- **Loader DLLs re-staged:** n/a
- **Not done / follow-ups:** Eight other icons are also drawn past the inset box: library (to x 23.5; the leaning book
  may clip), lobbies (1.9–22.1), amplifier, bell, sparkles, alert, shield and github (the last two are stock Feather,
  1–22). They're listed in `KNOWN_OUTSIDE` in the test; candidates for a backlog item.

## Review and smoke

- Code review (medium): no bugs in the fix. Findings on the snapshot tool (noise floor, size-change details, docs) were
  fixed on `dev-harness` (7300423). Test 11.2 was widened from 3 sidebar icons to every icon with an explicit known list.
- Smoke test: app flows A1–A5 (default snapshot routes): pass, no new failed calls or JS errors. Full checklist with #3–#7, 2026-12-09: ✅ (G6 not run); table in `../7-dotnet-profile-pictures/README.md`.
