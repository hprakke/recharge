---
name: run-app
description: Build and launch the Recharge app (next/) on Windows (live devtools) or Linux (snapshot mode), then inspect, click and screenshot it. Use to reproduce or verify any UI/app bug or change - "it builds" is not verification.
---

# Run and inspect the app

Windows: steps below (WebView2 + `tools/run-app.ps1`). Linux: see the Linux section. Ad-hoc output lands in `.run-app/` (gitignored); evidence for a backlog item goes in `.backlog/items/<#>-<slug>/evidence/`.

1. **Launch:** `powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 [-Route '#/settings'] [-RealData] [-NoBuild] [-Visible]`
   - From Git Bash, prefix `MSYS_NO_PATHCONV=1` to any command carrying a `#/...` route (`-Route`, `devtools.js eval "location.hash='#/x'"`): MSYS rewrites `/settings` into `C:/Program Files/Git/settings` and the app shows Not found.
   The window opens **off-screen and without focus** by default, so tests never take over the user's screen; drive it only through `tools/devtools.js` / `ui-snapshot.mjs` (CDP), never real mouse/keys. `-Visible` keeps it on screen (only when the user wants to watch).
   - Builds the UI + app (Debug, win-x64), starts it with devtools on port 9222, waits until the page loads.
   - Default data is isolated (`.run-app/data`): logged out, empty library. Use `-RealData` only when the bug needs the
     user's account/library (profile pictures, uploads, updates) — it touches their real settings, so say so first.
   - Fails with "app exited early" / "port not ready" → read `.run-app/app.err.log`.
2. **Inspect** (each call is independent):
   - `node tools/devtools.js eval "<js>"` — read DOM/state; navigate with `location.hash='#/library'`. Routes: see `ui-src/router.ts`. Wrap waits in a Promise: `new Promise(r=>setTimeout(()=>r(...),1500))`.
   - `node tools/devtools.js click "<css selector>"` — prints `OK` / `NOT_FOUND`.
   - `node tools/devtools.js screenshot .run-app/<name>.png`, then Read the PNG to see it.
3. **Verify a fix:** `node tools/ui-snapshot.mjs capture before --item <#>` (before editing code), rebuild + relaunch, `capture after --item <#> --replay before`, `compare before after --item <#>` — visual + navigation + behaviour per route (see `test-cases` skill). Show the user the table and diff images.
4. **Stop:** `powershell -ExecutionPolicy Bypass -File tools/run-app.ps1 -Stop` when done (also done automatically on relaunch).

Show the user progress step by step (launch → navigate → screenshot), not one silent batch.

## Linux

No live devtools session (WebKitGTK has no debug port). Use the app's snapshot mode via `tools/run-app.sh`:
- `bash tools/run-app.sh shot .run-app/<name>.png --route '#/settings' [--js "document.title = String(document.querySelectorAll('.card').length)"]`
  — loads the route, runs the JS, prints `document.title` (put DOM checks there), saves the PNG, exits. Read the PNG.
- `bash tools/run-app.sh open --route '#/x'` — opens normally with the WebKit inspector (manual).
- Same `--real-data` / `--no-build` flags. Needs `libwebkit2gtk-4.1` + .NET 10 (see `docs/local-setup.md`).
