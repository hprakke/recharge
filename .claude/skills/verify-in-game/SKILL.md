---
name: verify-in-game
description: Launch IGTAP through the Recharge app with the loader, then screenshot, send input and read Player.log to reproduce or verify in-game bugs (DOTnet, skins, indicators, Amplifier playtest). Use for any change under Recharge.Loader*/ModApi/Module.*.
---

# Verify in game

Windows only. Needs the game (`IGTAP_DIR`), Steam running, and the loader installed. Uses real input on the game window:
`key`/`click` are pre-allowed (no prompt), so **before each input sequence tell the user "hands off mouse/keyboard for
~N s"** — once per sequence, not per keypress.

**The game window takes focus and covers the editor, so the user can't answer while it is up.** Ask every question
(repro, what to click, OK to start a run / touch the save) **before** launching the game. If a question comes up
mid-session, close the game first (`window.recharge.call('game.close')`), then ask; relaunch after the answer. Never
open an AskUserQuestion dialog while the game is running.

1. **App + loader:** use the `run-app` skill to launch the app (default isolated data is fine). Check the loader:
   `node tools/devtools.js eval "window.recharge.call('loader.status')"` → `state`: `installed` / `notinstalled` / other.
   - **Changing the loader in the user's game (install / repair / uninstall) — ALWAYS ask the user first, every time,**
     naming the action. It patches `Assembly-CSharp.dll` in their game (original kept as
     `Assembly-CSharp.dll.recharge-original`). Game must be closed: check `window.recharge.call('game.running')`.
     Then `window.recharge.call('loader.install' | 'loader.repair' | 'loader.uninstall')` and re-check `loader.status`.
     Without the app's devtools: `bash tools/repair-loader.sh` repairs from the staged DLLs (refuses while IGTAP runs).
     Standing exception: the user has allowed running a repair after each staged loader fix without asking (game closed).
   - Testing a loader change: run the `stage-loader` skill, relaunch the app **with a build** (`tools/run-app.ps1`,
     not `-NoBuild`: the app copies `loader/*.dll` into its bin at build time, so a `-NoBuild` relaunch repairs with the
     old DLLs and `loader.status` reports "ModApi differs"), then — after asking — **repair** so the game gets the new DLLs.
2. **Launch the game:** `node tools/devtools.js eval "window.recharge.call('game.launch', {modded: true})"`, then
   `powershell -ExecutionPolicy Bypass -File tools/game.ps1 wait`.
   - Map playtest: `window.recharge.call('game.testMap', {folder: '<map folder>'})` instead.
3. **Look:** wait ~10 s after `wait` (the first window is a black 320×240 splash), then
   `tools/game.ps1 shot .backlog/items/<#>-<slug>/evidence/<test id>-<before|after>-<what>.png "<test id> AFTER | where | what to see"`
   (naming, captions, pairs and the index: test-cases skill, Evidence)
   (ad-hoc: `.run-app/`) and Read the PNG (expect 1920×1080; main menu shows **Mods >**).
   Loader/mod output: `tools/game.ps1 log 60 Recharge` (prefixes `[Recharge]`, `[RechargeMaps]`, `[Recharge:<modId>]`;
   healthy start logs `Loaded built-in 'Navigator' / 'Skinmod' / 'DOTnet'`); errors: `tools/game.ps1 log 80 Exception`
   (the vanilla game throws a harmless `Keybinds.txt` FileNotFoundException on first run). App↔game link:
   `game.state` → `running: true` once linked.
4. **Act:** `tools/game.ps1 key 0x1B` (Esc = pause menu, where mod menus live), `tools/game.ps1 click <x 0-1> <y 0-1>`.
   Screenshot after each action to confirm where you are; game state is in `window.recharge.call('game.state')`.
   Menus: a click highlights an entry; Enter (`key 0x0D`) selects it. Pause → Mods: click Mods only (Enter after the
   click opens the first mod). Into the world: Start Game → Base Game → a save, each click + Enter.
5. **Close:** `node tools/devtools.js eval "window.recharge.call('game.close')"`, then `tools/run-app.ps1 -Stop`.

**Multiplayer (DOTnet) without a second player or the live relay:**
- Relay on this machine: `dotnet build next/src/Recharge.Relay -c Release`, then run
  `dotnet next/src/Recharge.Relay/bin/Release/net10.0/Recharge.Relay.dll` in the background (port 7777).
- Bot: `node tools/shadow-bot.js 127.0.0.1 7777 "Test Lobby" Shadow 1 "" [--skin=<folder>] [--copy-avatar]` hosts
  lobby #1 and copies the first joiner 1 s behind (movement, dash/jump indicators, ready + all abilities for co-op).
  `--skin` wears a skin folder; `--copy-avatar` shows the joiner's profile picture on the bot (the game fetches it
  from the hub: a live read, ask first). Look flags: `--avatar=/api/avatars/..` (in Git Bash run with
  `MSYS_NO_PATHCONV=1`; the bot also strips a mangled `C:/Program Files/Git` prefix), `--gradient=#a,#b`, `--chat=<text>`
  (said on join), `--frame=<id>[:#c1,#c2]`, `--shape=hex`, `--fx=shimmer+pulse` (frame/shape/fx use the built app UI:
  run `node next/tools/build-ui.mjs` first). `--join=<lobbyId>` joins an existing lobby as a guest (6th positional = name
  to follow; no all-abilities unless `--all-abilities`); `--sync-file=<path>` writes the co-op state the bot mirrors
  (money, upgrades, abilities) as JSON to check sync. More players: `tools/stress-lobby.js`.
- Join from the game: `window.recharge.call('game.intent', {kind: 'lobby.join', args: {lobbyId: 1, relay: '127.0.0.1:7777'}})`;
  host instead: `{kind: 'lobby.host', args: {name: 'Test', relay: '127.0.0.1:7777'}}`. Never Host from the in-game
  menu in a test: that announces a lobby on the live relay.

Report step by step with screenshots: what you expected, what the game showed, the relevant log lines.
