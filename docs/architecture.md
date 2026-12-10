# Architecture and refactor assessment

Snapshot of 2026-12-08 (`dev` @ f8e7878). Sizes are tracked lines of code; churn/fix counts are commits touching a file
(fix = message contains "fix"). History starts 2026-09 (406 commits). Items marked *(unverified)* are inferences.

## Map

```
                      ┌──────────────── Windows / Linux ────────────────┐
  launcher/ (Rust) ──►│ Recharge.App (.NET 10 host)                      │
  installs + updates  │   Windows/ | Native/   WebView2 | WebKitGTK shell│
                      │   Bridge/  call("x.y") registry  ◄── ui-src (TS) │
                      │   Library, Settings, Updates, Account, Social... │
                      │   Patcher (Mono.Cecil) ── hooks Assembly-CSharp  │
                      │   Link: LinkServer (127.0.0.1, one game) ◄─┐     │
                      └──────────────┬─────────────────────────────┼─────┘
                         HTTP        │ social WS/voice             │ TCP intents/state
               recharge-hub (other repo)   Recharge.Server         │
               library, accounts,          (DMs, servers, voice)   │
               uploads, updates                                    │
                                          IGTAP (Unity) ── Recharge.Loader ─► LinkClient
                                             modules: Maps · Skins · Net (DOTnet) ── Relay (multiplayer)
```

**Request path in the app:** UI page (`ui-src/pages/*.ts`) → `bridge.ts call(name, args)` → `window.recharge` →
`Bridge/BridgeDispatcher` → handler registered in `Bridge/*Commands.cs` (`registry.Register("library.install", …)`) →
feature code (`Library/`, `Settings/`, …) or `HubClient` (HTTP to the hub).

**App ↔ game:** the app launches the game (`Game/SteamGameLauncher`), `Recharge.Link.LinkServer` admits one authenticated
game connection; inside the game `RechargeLoaderBootstrap` connects with `LinkClient`, and modules (`NetLink`, `SkinsModule`)
exchange intents/state over it.

**Amplifier co-editing (#29/#30):** `ui-src/amp/collab/session.ts` (pure: batches the map's `(layer, key, value)` changes,
applies others' without touching undo, cursors, authors) and `collab/social.ts` (transport). Rooms are in-memory on
`Recharge.Server` (`AmpRooms.cs`): `POST/DELETE /api/amp/rooms[/<code>]`, `PUT/GET .../snapshot` for the whole map, and
`amp.join/leave/ops/cursor` socket frames relayed to the room. `SocialHub` passes `amp.*` frames through to the UI feed.
Socket frames are capped at 16 KB and ~10/s per connection, so ops go in ≤12 KB batches, at most 2 per 300 ms flush.

### Project layers (`next/src`)

| Layer | Projects | Target |
|---|---|---|
| Shared | `Core` (models, JSON) | netstandard2.1 |
| Libraries | `Link`, `Net`, `MapDoc` → Core | netstandard2.1 |
| In-game | `ModApi` (no deps) · `Loader.Core` → Core · `Module.Maps/Skins/Net` → Loader.Core, ModApi (+MapDoc/Net/Link) · `Loader` → all modules | netstandard2.1, needs the game |
| App | `App` → Core, Net, Link, Patcher; `Patcher` (Mono.Cecil) | net10.0 |
| Servers | `Server` (social), `Relay` (multiplayer) → Core | net10.0 |

Layering is clean: no cycles, `Core` at the bottom, game-dependent code isolated in the loader/module projects.

### Sizes

| Area | LOC | Notes |
|---|---|---|
| `Recharge.App` (C# + ui-src) | 55k | ui-src ≈ 46k of it |
| ↳ `ui-src/amp-legacy` | 12.9k | old editor copy — see dead weight |
| ↳ `ui-src/amp` | 7.6k | live Amplifier |
| ↳ `ui-src/social`, `notebook`, `profile` | 4.9k, 4.8k, 2.8k | |
| ↳ `Bridge/` (C#) | 2.8k | 27 command files |
| `Module.Maps` | 11k | in-game maps/playtest |
| `Module.Net` (DOTnet) | 5k | `HostPanelController` 1.1k, `Menus` 1.1k, `Network` 0.9k, `CoopMode` 0.8k, `HideSeekManager` 0.2k |
| `Server` / `Relay` | 4.6k / 1k | |
| Legacy `app/` (JS + Tauri Rust) | 25k + 11k | build retired |

### Hotspots (`next/`, since 2026-11-01)

| File | Changes | Fix commits |
|---|---|---|
| `ui-src/styles/components.css` | 18 | 7 |
| `ui-src/pages/home.ts` | 14 | 5 |
| `ModApi/MenuPager.cs` | 10 | – |
| `Module.Maps/MapMenuBuilder.cs` | 8 | – |
| `ui-src/pages/library.ts` | 8 | – |
| `ui-src/icons.ts` | – | 4 |
| `Module.Net/Dotnet/Network.cs`, `Menus.cs` | 5 each | 3 each |

Before the move to `next/`, the top bug-fix file in the repo was the multiplayer mod (`RechargeMultiplayerMod.cs` 30 fix
commits, `HostPanelController.cs` 26) — now `Module.Net/Dotnet`. Multiplayer has been the most bug-prone area throughout.

## Verdicts

### Leave as is
- **Project layering and the bridge registry.** Simple and consistent; adding a command is one `Register` call.
- **`MapDoc`** (`DocOp`, `Transaction`, `OpJson`): an operation-based document model — already the right base for
  undo, live edit (34), multiplayer Amplifier (29) and collaborative maps (30). Build on it, don't replace it.

### Tidy while fixing (no separate refactor)
- **`Module.Net/Dotnet`** — items 3, 4, 6, 7, 28, 37. `HostPanelController`/`Menus` are 1.1k-line UI controllers;
  split per panel when a fix touches them. Note `HideSeekManager` already exists (item 37 is partly built).
- **`styles/components.css`** — top churn + fix hotspot, one 850-line sheet. Split per component as items 11, 12, 14, 15 touch it.
- **`pages/home.ts`** — item 40 rewrites it anyway.
- **`social/messages.ts`** (2.1k) — only if social items land.

### Design before building
- **Settings (16)** — merging pages is a restructure of `ui-src/settings` + `Bridge/SettingsCommands`; plan it as one change.
- **ReNode (18), multiplayer Amplifier (29), collaborative maps (30), trigger system (33)** — need a design on top of
  `MapDoc` + `Module.Maps` first (use the `feature-dev` architect agent).
- **Mod review / moderators (26, 27)** — live in `recharge-hub`, not here.

### Dead weight (needs the main dev's sign-off — `next/` is a synced mirror)
- **`ui-src/amp-legacy/`** (12.9k) — no `.ts`, `.cs` or build script references it; it is still copied into the shipped
  `ui/` *(unverified: could be loaded by a runtime path string)*.
- **`app/src-tauri/`** (11k Rust) — the Tauri build job is retired.
- **`app/src/**`** except `version.json`, `beta.json`, `live.json` (read by CI) and `maps/**` (still published by
  `amp-hub.yml` for old installs).
- **`loader/`** — the earlier loader; only its `docs/` describe the current mod API.

### Risks
- **Thin automated test coverage for `next/`** — started 2026-12-08 in root `tests/` (xUnit + node:test); grows per backlog item.
  UI regressions: `tools/ui-snapshot.mjs` before/after; in-game: `verify-in-game` + `docs/smoke-test.md`.
- **Committed loader DLLs** — see `.claude/rules/loader-dlls.md`.
- **Two sources of truth** — `next/` here vs `recharge-next`; agree a workflow with the main dev.

## Recommendation

No up-front refactor. Fix backlog items with "tidy while fixing" in the hot files, design the large Amplifier features on
`MapDoc` before writing them, and raise the dead-weight cleanup with the main dev (≈50k lines across `amp-legacy`, `app/`
and `loader/`).
