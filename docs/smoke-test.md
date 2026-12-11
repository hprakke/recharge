# Smoke test

Run before every PR into `dev`. Visuals, navigation and behaviour are checked together for each flow: a flow passes only
if it looks right, the right things are reachable, and it does the right thing (no failed bridge calls / JS errors /
loader exceptions beyond the known ones below).

App flows are covered by `node tools/ui-snapshot.mjs` (capture `before` on the base, `after --replay before` with the change, compare; `--item <#>` keeps it with the backlog item).
In-game flows use the `verify-in-game` skill: each step = screenshot + `Player.log` lines + `game.state`.

**Grows with every in-game fix:** add the flow that proves the fix stays fixed (tag it with the backlog number).

## App (isolated data, logged out)

| # | Flow | Pass when |
|---|---|---|
| A1 | Launch → Home | renders, sidebar Home/Library/Community/Notebook/Settings |
| A2 | Library: maps, mods, skins, backgrounds tabs | each lists items; switching tabs keeps the sidebar on Library |
| A3 | Library item panel (`#/library/item/<kind>/<id>`) | opens on the item's own kind |
| A4 | Community, Notebook | render without errors |
| A5 | Settings: Game, Appearance, About | game path found; loader status shown; theme options render |

Known, expected in logged-out runs: `account.me` / `social.request` fail with "not logged in".

## App (real data, logged in) — when the change touches account/social/profile

| # | Flow | Pass when |
|---|---|---|
| R1 | Log in, profile page | avatar, name colour, frame render |
| R2 | Messages | conversation list loads, sending works |

## In game (loader installed, Steam running)

| # | Flow | Pass when |
|---|---|---|
| G1 | Launch modded from the app | window `IGTAPfullGame`; log shows `Loaded built-in 'Navigator' / 'Skinmod' / 'DOTnet'`; `game.state.running` true |
| G2 | Main menu → **Mods >** | panel lists DOTnet, Skinmod |
| G3 | Start game, pause (Esc) | pause menu shows mod rows |
| G4 | Skinmod: apply a skin | player renders with the skin, correct ability indicators |
| G5 | DOTnet: host a lobby | host panel opens, no exceptions in log |
| G5b | DOTnet lobby (local relay + `tools/shadow-bot.js`): hold B and pick an emote, hold Tab, press V, type `/ts`, `/set laps 2`, `/rc` | emote shows over your head; player list shows ping/rank/score; V watches the bot (Shift+V back); chat lines get times; `/rc` prompts Y/N and starts the round when all are ready |
| G6 | Amplifier: Test in game | map loads and plays |
| G7 | Close from the app | game exits, `game.running` false |

Known, harmless: first run logs a `Keybinds.txt` FileNotFoundException (vanilla game).
