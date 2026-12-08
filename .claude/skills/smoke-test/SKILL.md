---
name: smoke-test
description: Run the docs/smoke-test.md regression checklist (app + in-game) and report pass/fail per flow with evidence. Use before every PR into dev, and after any change to the loader or a shared area.
---

# Smoke test

1. **Automated suites first** (`run-tests` skill). Stop on failures.
2. **App flows (A*)**: `tools/run-app.ps1`, then `node tools/ui-snapshot.mjs capture after --item <#> --replay before` (default routes
   cover A1–A5). If a `before` capture from the base exists, `compare before after --item <#>`; otherwise review each route's PNG, `.nav.json`
   and `.behaviour.json` (failed calls/JS errors other than the known "not logged in" ones = fail).
3. **Real-data flows (R*)**: only when the change touches account/social/profile — ask before `-RealData`.
4. **In-game flows (G*)**: `verify-in-game` skill. Warn the user before input. Per flow: screenshot + `game.ps1 log` +
   `game.state`; judge visuals, navigation and behaviour together.
5. **Report** a table `# | Flow | Result | Evidence` (paths to screenshots, log excerpts) for the PR. A fail blocks the PR
   unless the user accepts it as known.
6. Close the game and app.
