# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Recharge: a community launcher + mod toolkit for the Unity game IGTAP. Start with `docs/repo-structure.md` (the authoritative map) and `CONTRIBUTING.md`.

Team decisions (see `docs/dev-workflow.md`):
- **Dead code:** log it in `docs/architecture.md`; remove only when a backlog item's fix needs it.
- **`next/` vs `recharge-next`:** which is canonical is unresolved; put a fix where it belongs and flag uncertainty to the user.
- **IGTAP updates break the loader:** note it when relevant; don't build process around it unasked.
- **No staging hub:** never test against the live hub with writes; use a local fake (`Recharge.Server/FakeHub.cs`) or isolated data.

## Pushing = releasing

CI publishes straight to the community update hub/CDN (not GitHub releases): **`dev` → beta channel, `master` → stable channel**. The branch tip *is* the release. Others on the team commit beta work straight to `dev`; **we don't**: work on a branch off `dev` and PR into `dev`. Commit on the branch; never push or open a PR unless the user says so. Don't change other people's flow (proposals: `docs/dev-workflow.md`). `update-hub.yml` fires on pushes touching `app/**` (except `app/src/maps/**`), `loader/**`, `electron/**`, `next/**`, `content/**`, `launcher/**` and the `tools/` build scripts; `amp-hub.yml` publishes only the Amplifier editor on `app/src/maps/**` changes. Directory paths are referenced by CI and build scripts — treat them as an API and grep `.github/workflows/` before moving anything.

## Components (what's live vs. legacy)

- **`next/` — the shipping app.** A .NET 10 host (`Recharge.App`) rendering a TypeScript/HTML UI in WebView2 (Windows) / WebKitGTK (Linux). It is a mirror synced from a separate `recharge-next` tree (`next/DO-NOT-EDIT.txt`); never move/rename/restructure files under `next/`. In practice recent fixes in this repo are made directly to files under `next/src/` — keep edits in place and layout unchanged. Key projects:
  - `Recharge.App` — host, native shell (`Windows/`, `Native/`), JS bridge (`Bridge/`), features (Library, Social, Amp, Settings, Updates…). UI source is `ui-src/` (`.ts` stripped to `.js` by `next/tools/build-ui.mjs` into the generated, untracked `ui/`).
  - The in-game loader ("RechargeLoader 2"): `Recharge.Loader` (Unity runtime: bootstrap/host/ticker), `Recharge.Loader.Core` (logic, mod discovery, skins/maps file handling), `Recharge.ModApi` (what mods compile against), built-in modules `Recharge.Module.Maps` / `.Skins` / `.Net`, and `Recharge.Patcher` (patches the game's `Assembly-CSharp.dll`).
  - `Recharge.Server` (social server: DMs, servers, voice; the update hub/library/accounts are the separate `recharge-hub` repo), `Recharge.Net`/`Recharge.Relay`/`Recharge.Link` (networking), `Recharge.MapDoc` (map document model), `Recharge.Core` (shared models/JSON).
- **`launcher/`** — Rust bootstrapper users download; installs/updates the app from the hub, self-rolls-back bad updates. `.cargo/config.toml` statically links the CRT on Windows (required on clean installs).
- **`app/`** — the old Tauri app. Superseded, but **still a live source**: CI reads `app/src/version.json` (base version) and `app/live.json` (API level), `app/src/beta.json` holds the beta build number (bumped in "Beta build N" commits), and `app/src/maps/**` is the **old** Amplifier editor (still published by `amp-hub.yml` for old installs; a copy runs in `next/` as `ui-src/amp-legacy` via a Tauri shim). The live editor is `next/src/Recharge.App/ui-src/amp/`.
- **`loader/`** — the earlier RechargeLoader (decompile-patch-rebuild pipeline in `build-loader.ps1`). Docs (`loader/docs/`) still describe the mod API concepts; the current loader lives in `next/src/Recharge.Loader*`.
- **`electron/`** — not legacy: a small runner the app downloads on demand to play Unity WebGL builds of old IGTAP versions.
- `content/` (bundled content + `build-index.js` → `index.json`), `installer/` (NSIS/shell/PKGBUILD bootstrap installers), `tools/` (publish/build scripts, bots, `course-solver/`).

## Committed loader binaries (common pitfall)

The loader/module projects reference Unity and the game's DLLs from a local IGTAP install (`GameManagedDir`, defaulting to the Linux Steam path; pass `-p:GameManagedDir=...` on Windows). Without the game they compile **nothing** (`<Compile Remove="**/*.cs" />`), so CI cannot build them. Instead the built DLLs are committed in `next/src/Recharge.App/loader/*.dll` and shipped as content. **Any change to `Recharge.Loader*`, `Recharge.ModApi`, or `Recharge.Module.*` source must be rebuilt against the game and the DLLs re-staged into that folder in the same commit** — otherwise the fix silently doesn't ship (this has happened; see commit 7f38ce3). Stage with `tools/stage-loader.sh` (the `stage-loader` skill); put them in the local game with `tools/repair-loader.sh` (same as the app's Repair; never copy DLLs into Managed by hand).

## Build / test commands

Local dev on Windows (Linux supported for builds + `tools/run-app.sh`; setup: `docs/local-setup.md`); shell scripts run in Git Bash. Skills: `test-cases` (start of every backlog item), `run-tests`, `smoke-test` (before every PR), `build-app`, `run-app` (launch + screenshots), `verify-in-game` (game screenshots/input/log), `stage-loader`; path-scoped rules in `.claude/rules/`; shared permissions in `.claude/settings.json`. The game folder comes from the `IGTAP_DIR` env var. Backlog: `.backlog/` (list + one file per item in progress). Architecture map + refactor verdicts: `docs/architecture.md`.

**Keep these current:** when a change affects tooling, commands, paths or workflow, update the matching `.claude/skills`, `.claude/rules`, this file and `docs/` in the same commit.

```bash
# App (next/)
node next/tools/build-ui.mjs
dotnet publish next/src/Recharge.App -c Release -r win-x64 --self-contained -o next/publish/windows-x64   # or linux-x64
bash tools/build-next-dir.sh --platform windows-x64 --publish next/publish/windows-x64 --out dist/windows-x64

# Loader module, e.g. after editing Skins (needs the game installed)
dotnet build next/src/Recharge.Module.Skins -c Release -p:GameManagedDir="<IGTAP>/IGTAPfullGame_Data/Managed"

# Launcher
cargo build --release --manifest-path launcher/Cargo.toml
```

`next/Directory.Build.props` sets `TreatWarningsAsErrors` and nullable enabled — warnings fail the build.

## Working on a bug or feature

**Always start with the `work-item` skill** for any fix, feature or backlog item, even when the request is casual.
It asks the clarifying questions, branches off `dev`, writes tests first, implements, verifies (tests + UI snapshot +
in-game), runs a local code review and the smoke test, drafts change notes, and asks before every commit, push and PR.
Hard guards in `.claude/hooks/guard-git.mjs` (PreToolUse): no commits on `dev`/`master`, no pushing them, no loader
source without re-staged DLLs (escape: `[loader-source-only]` in the message, only with the user's OK).

## Testing (every backlog item)

Every fix/feature follows the `test-cases` skill: test table first, a regression test that **fails before and passes
after**, `tools/ui-snapshot.mjs --item <#>` before/after diff (visual + navigation + behaviour, judged together — it's a game; media masked and hub data replayed so live content isn't a false change), and the
`smoke-test` checklist (`docs/smoke-test.md`) before a PR. PRs use `.github/pull_request_template.md`.

- `next/` tests live in root `tests/` (never inside `next/`): `dotnet test tests/dotnet/Recharge.Tests` (xUnit, game-independent projects only) and `node next/tools/build-ui.mjs && node --test tests/ui/` (imports the built `ui/`). Harness hooks: `node --test tests/hooks/`.
- Legacy `app/tests/*.test.mjs`: standalone Node scripts for the old `app/src` UI and old Amplifier (`node app/tests/<name>.test.mjs`).
- Launcher: `cargo test --manifest-path launcher/Cargo.toml`, `launcher/tests/integration.sh`.
- Unity/in-game behaviour can't be unit-tested: scripted `verify-in-game` steps with screenshot + log evidence; each in-game fix adds a smoke flow.
- CI only builds/publishes (`.github/workflows/update-hub.yml`); it runs no tests (proposal in `docs/dev-workflow.md`).

In-game checks (Windows): `tools/game.ps1` (wait/shot/key/click/log, wraps `tools/game-input.ps1`; ad-hoc output in `.run-app/`, item evidence in `.backlog/items/<#>-<slug>/evidence/`, both gitignored) — see the `verify-in-game` skill. Evidence files are named `<test id>-<before|after|pair>-<what>`, captioned, paired and indexed in `evidence/README.md` (`tools/evidence.ps1`; test-cases skill). Multiplayer without a second player: local relay + `tools/shadow-bot.js` (verify-in-game skill).
