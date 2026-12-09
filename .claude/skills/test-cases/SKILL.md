---
name: test-cases
description: Before changing code for a backlog item, write its test cases (with levels), a failing regression test and a "before" UI snapshot; after the change, prove the fix and fill the PR template. Use at the start of every backlog fix or feature.
---

# Test cases for a backlog item

Visuals, navigation and behaviour matter together (it's a game): every case says what the user sees, what they can
reach, and what happens.

## Evidence: one file per point, named and captioned
Evidence lives in the item's `evidence/` (gitignored). A reader must see what each file shows without asking:
- **Name:** `<test id>-<before|after|pair>-<what>.<ext>`, e.g. `3.2-after-dotnet-panel.png`, `7.1-before-unit.txt`.
  Before = base code (`dev`), after = the fix. No step numbers (`a3`, `c7`...).
- **Caption every game shot:** `tools/game.ps1 shot <file> "<test id> BEFORE|AFTER | where | what to see"`
  (`tools/evidence.ps1 caption` for an existing image). BEFORE is drawn orange, AFTER green.
- **Pair before/after:** `tools/evidence.ps1 pair <before> <after> <test id>-pair-<what>.png "<title>"`: one image,
  before left, after right. The pair is what reviewers open first.
- **Index:** `evidence/README.md`, one table row per test: `Test | Look at | Shows`. Every file in `evidence/` is in
  the index; `tools/evidence.ps1 check .backlog/items/<#>-<slug>` lists strays. Exploratory and intermediate shots
  go to `.run-app/`, never into `evidence/`. Keep only the final before and after per test.

## Before touching code
1. Read the item in `.backlog/backlog.md` and the code involved (LSP; `docs/architecture.md` for the area).
2. **Draft the test table** in the item record (`.backlog/items/<#>-<slug>/README.md`, Test cases section) and show it to the user before coding:
   `ID (item.n) | Level | Given / When | Expected | Result | Evidence`. Pick the lowest level that catches it:
   - unit — pure logic: C# in `tests/dotnet/Recharge.Tests/<Project>/`, TS in `tests/ui/*.test.mjs` (imports built `ui/`)
   - component — one bridge command (call the handler with JSON) or one UI module
   - integration — app flow via `run-app` + `node tools/devtools.js`
   - in-game — `verify-in-game` (screenshot + log + game.state per step)
   - visual — `tools/ui-snapshot.mjs` before/after
   Always include: the bug's own regression case, one "neighbour still works" case, and edge cases.
3. **Write the regression test and run it — it must FAIL** on the unfixed code (save the output to the item's
   `evidence/<test id>-before-unit.txt`). If it can't
   be automated (in-game/visual), script the manual steps and capture the failing screenshot/log.
4. **Capture the before snapshot** (app changes): `tools/run-app.ps1`, then
   `node tools/ui-snapshot.mjs capture before --item <#> [--routes ...]` (add the routes the item touches). Output goes to
   the item's `evidence/snapshots/`. Media is masked and each route loads cold, so live hub content doesn't show up as
   a change.

## After the change
5. Rebuild, rerun: the regression test PASSES; full suites pass (`run-tests` skill).
6. `node tools/ui-snapshot.mjs capture after --item <#> --replay before` (answers matching bridge calls with the data
   `before` saw) → `compare before after --item <#>`. Every `changed` or `minor (N px)` route must be intended (explain
   it) or it's a regression — fix it. Read the diff images. `--no-mask` when the item is about images or media.
7. Run `docs/smoke-test.md` flows relevant to the area (all of them before a PR). In-game fixes: add a smoke flow.
8. Fill `.github/pull_request_template.md`: change notes, the test table with results, regression proof (fail → pass),
   snapshot summary, smoke results. Record all results in the item record; mark `[x]` in `.backlog/backlog.md` in a separate commit after the PR merges (never on the fix branch).
