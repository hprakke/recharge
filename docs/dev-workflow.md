# Dev workflow: current state and suggestions

Answers from the main dev (2026-12-08) and suggestions. **Suggestions are proposals only — the current flow is unchanged
until the team agrees.**

## Current state

| Topic | Today |
|---|---|
| Branches | `dev` = beta channel, `master` = stable. The team commits beta work straight to `dev`; **we** branch off `dev` and PR into it (the team flow is not being changed). Outside contributors (no write access) push to their fork and PR from there; remotes: `origin` = SumDumIdiut/recharge (pull), `fork` = own fork (push). |
| `next/` vs `recharge-next` | Unclear: changes bleed both ways. Fixes should go where they belong. A refactor to resolve it is acceptable. |
| Loader DLLs | No documented build process. The main dev points to the released app version (0.1.12, build 100) — that identifies the release, not how the DLLs were built. The committed DLLs all report 1.0.0.0; only `Recharge.Module.Skins.dll` carries its source commit (7f38ce3), none record the game build. `tools/stage-loader.sh` is our process. |
| Dead code | Log it (`docs/architecture.md`); remove only as part of a backlog item that needs it. |
| Hub (`recharge-hub`) | Separate repo, access pending. No staging hub: hub-dependent work is tested against a local fake. |
| IGTAP updates | A Steam update to the game breaks the loader. No process yet. |
| Linux tooling | `tools/run-app.sh` is **untested** — Linux dev to run `bash tools/run-app.sh shot .run-app/test.png --route '#/settings'` and report. In-game tools (`tools/game.ps1`) are Windows-only. |

## Suggestions

### Branches
1. Short-lived branches off `dev`: `fix/<backlog#>-<slug>`, `feat/<backlog#>-<slug>`.
2. PR into `dev`; merging publishes beta, so the PR is the release gate (build passes, verified in app/game).
3. `dev` → `master` by PR when beta has been stable for a while; bump `app/src/beta.json` in its own commit.
4. Reference backlog numbers (`.backlog/backlog.md`) in branch names and commits.

### One source of truth for the app
Pick one of:
- **A. This repo is canonical.** Retire the `recharge-next` sync; delete `next/DO-NOT-EDIT.txt`; `next/` becomes ordinary
  source. Simplest for contributors (one place to fix things).
- **B. `recharge-next` is canonical.** All app/loader changes go there and are synced here; nothing is edited in `next/`
  directly. Needs everyone to have access to `recharge-next`.

Recommendation: **A** — most recent fixes already land directly in `next/`. Either way it's a team decision.

### Loader DLLs
Commit the DLLs from one documented script, built against a stated IGTAP build, in the same commit as the source
(see `.claude/rules/loader-dlls.md`). A small manifest beside them (game build id + source commit) would make stale
DLLs detectable.

### Game updates
When IGTAP updates on Steam: rebuild the loader against the new game (`stage-loader`), check the patch anchor still
applies (`Recharge.Patcher`), smoke-test with `verify-in-game`, then ship. Track the game build id the loader was built for.

### Tests in CI
CI runs no tests today. A separate `pull_request` workflow running `dotnet test tests/dotnet/Recharge.Tests` and
`node --test tests/ui/` would publish nothing (no channel push) and catch regressions before merge. Team decision.

### Hub testing without a staging hub
`next/src/Recharge.Server/FakeHub.cs` exists — a local fake hub for the social server. For app-side hub work, point the
app at a local fake rather than the live hub.
