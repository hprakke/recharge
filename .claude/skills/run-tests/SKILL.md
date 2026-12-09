---
name: run-tests
description: Run the repo's automated tests - next/ unit tests (tests/dotnet xUnit, tests/ui node:test), legacy app/tests, launcher. Use after any code change and before every PR.
---

# Run tests

Setup: `docs/local-setup.md`. Tests for `next/` live in root `tests/` (never inside `next/`, which is a synced mirror).

- **`next/` C#** (Core, MapDoc, Link, Net, Relay, Server, App logic — not loader/module projects, they need the game):
  `dotnet test tests/dotnet/Recharge.Tests` · one test: `--filter "FullyQualifiedName~DocPathTests"`.
  New tests: `tests/dotnet/Recharge.Tests/<Project>/<Thing>Tests.cs`; add a `ProjectReference` for a new project.
- **`next/` UI (TS)**: `node next/tools/build-ui.mjs && node --test tests/ui/` · one file: `node --test tests/ui/router.test.mjs`.
  Tests import the built `ui/*.js` via `tests/ui/_ui.mjs` (`await ui('lib/version.js')`). Only DOM-free modules unit-test
  this way; DOM/bridge behaviour is covered by `tools/ui-snapshot.mjs` and `run-app`.
- **Harness hooks** (`.claude/hooks/`): `node --test tests/hooks/` — runs each hook against a throwaway git repo. Run
  after changing a hook.
- **Legacy `app/src/**`** (old app + old Amplifier): `for t in app/tests/*.test.mjs; do node "$t" || echo "FAIL $t"; done`.
- **Launcher**: `cargo test --manifest-path launcher/Cargo.toml`; integration: `bash launcher/tests/integration.sh`.
- **In-game / visual**: not automated — `smoke-test` and `verify-in-game` skills.

Report failures with their output; don't summarise them away.
