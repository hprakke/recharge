---
name: work-item
description: Entry point for ANY bug fix, feature or backlog item ("fix #9", "work on the playlist bug", "add spike recolouring", "something is broken in..."). Runs the full flow - clarifying questions, branch, understanding, tests first, implementation, verification, local code review, smoke test, change notes - and asks before every commit, push and PR.
---

# Work on a bug or feature

Follow every step in order. Tell the user which step you're on; show progress, not one silent batch. Keep replies short.

## 1. Pin down the item — ask, don't assume
- Match it to `.backlog/backlog.md` (by number or description). Not there → propose adding it (next free number, right section).
- Ask what you can't find out yourself (one short batch, use AskUserQuestion):
  - Bug: exact repro steps, expected vs actual, where (app page / in game / Amplifier), logged in or not, since when.
  - Feature: what done looks like, scope limits, which screens/flows, anything it must not change.
  - Both: acceptance criteria — these become the test cases.
- Skip questions the code, backlog or `docs/` already answer.
- Create the item folder `.backlog/items/<#>-<slug>/` (or resume it): `README.md` from `.backlog/items/_template.md`
  with the questions and answers and the acceptance criteria. The folder existing is what marks the item in progress:
  **don't edit `.backlog/backlog.md` on a fix branch** (neighbouring items sit on adjacent lines, so parallel branches
  would conflict). Keep `README.md` current through every later step — it is the item's record. All evidence for the
  item (snapshots, screenshots, logs, test output) goes in its `evidence/` subfolder (gitignored), not `.run-app/`.

## 2. Branch
- Never work on `dev`/`master` (team rule for us: branch off `dev`, PR into `dev`). If on one, propose
  `fix/<#>-<slug>` or `feat/<#>-<slug>` off up-to-date `dev` and ask before creating it. Uncommitted changes → ask first.

## 3. Understand before changing
- `docs/architecture.md` for the area; LSP (definitions/references) to trace the code path; `.claude/rules/` that apply.
- Large or cross-project items (Amplifier features, DOTnet, settings merge): use the `feature-dev:code-explorer` agent
  to map the flow and `feature-dev:code-architect` for a design; agree the plan with the user (plan mode) before coding.
- Locate where the fix belongs (`next/` vs elsewhere; flag `next/`↔`recharge-next` doubt). Note dead code touched
  (log it; remove only if the fix needs it).

## 4. Tests first — `test-cases` skill
Test table shown to the user, regression test written and **failing**, `ui-snapshot capture before --item <#>` for app changes,
failing in-game evidence for game bugs.

## 5. Implement
- Smallest change that satisfies the acceptance criteria; match surrounding style. `next/` warnings are errors.
- Loader/ModApi/Module source changed → `stage-loader` skill (DLLs in the same commit); repair the loader in the game
  only after asking.

## 6. Verify — visuals, navigation and behaviour together
- `run-tests` (regression test now passes, all suites green).
- App: `run-app` + `ui-snapshot capture after --item <#> --replay before` → `compare before after --item <#>`; every
  change intended or fixed.
- Game: `verify-in-game` (warn before input). Add a smoke flow for in-game fixes.

## 7. Local code review
- Run the `code-review` skill on the diff (effort `medium`; `high` for loader/networking/save data), then fix what is
  real. Report what was found and fixed. Optionally `simplify` for cleanups.

## 8. Smoke test — `smoke-test` skill
Relevant flows always; the full checklist before a PR.

## 9. Change notes and docs
- Complete the item record (`README.md`): change notes, test table with results, regression proof (fail → pass), snapshot/in-game
  evidence, review findings, smoke results.
- Draft the PR body from `.github/pull_request_template.md`, filled from the item file. Save it as `.backlog/items/<#>-<slug>/pr.md`
  and show it.
- Update anything the change made stale: `.claude/skills`, `.claude/rules`, `.claude/CLAUDE.md`, `docs/` (architecture
  verdicts, smoke flows). Don't touch `.backlog/backlog.md` here; after the PR merges,
  mark the item `[x]` in a separate small commit.

## 10. Commit, push, PR — ask every time
- **Ask before committing** (show the file list + message). Commit message ends with the attribution lines.
- **Ask before pushing** — push the branch to **`fork`** (`git push -u fork <branch>`; the user has no write access to `origin` = SumDumIdiut/recharge). Never push `dev`/`master`.
- **Ask before opening the PR** into `SumDumIdiut/recharge:dev`: `gh pr create --repo SumDumIdiut/recharge --base dev --head hprakke:<branch> --draft --body-file .backlog/items/<#>-<slug>/pr.md`, or give the user `https://github.com/SumDumIdiut/recharge/compare/dev...hprakke:recharge:<branch>` when `gh` is unavailable.
- Approval for one of these never carries over to the next.
