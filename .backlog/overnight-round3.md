# Round 3 — more features

Same rules as rounds 1–2 (local only, no live writes, no game runs, tests for every item). Status: `[ ]` todo,
`[x]` done, `[=]` already existed, `[-]` dropped (reason).

## Amplifier (G)
- [x] G1. Layer opacity slider per layer (editor view only)
- [=] G2. Copy / paste between maps (clipboard survives switching maps) (round 1 A4 clipboard; cross-map test added)
- [x] G3. Map validation panel: click a problem to jump to it (no spawn, unreachable end gate, overlapping gates…)
- [x] G4. Pattern stamp: save a selection as a reusable stamp, place it from a Stamps panel
- [x] G5. Mirror the whole map left↔right as a new map
- [x] G6. Grid coordinate readout under the cursor + "go to x,y"
- [x] G7. Playtest: ghost replay of your best run drawn on the canvas
- [x] G8. Course outline view: list of courses with their gates, click to frame each
- [x] G9. Colour-blind safe overlay colours option for triggers/gates
- [x] G10. Bulk replace one tile set with another across the map (with preview count)

## Library / Home / Notebook (J)
- [x] J1. Library: compare two items side by side (size, version, author, tags)
- [x] J2. Library: "Recently viewed" row (last 10 opened detail panels)
- [x] J3. Home: personal stats card (items installed, maps played, hours in Recharge — local counts)
- [x] J4. Home: daily random map pick with reroll (seeded by date)
- [x] J5. Notebook: tags on notes + filter by tag
- [x] J6. Notebook: pin notes to the top
- [x] J7. Notebook: export all notes as Markdown file
- [x] J8. Library: tag cloud filter (most-used tags, click to filter)
- [x] J9. Library: bulk select + uninstall / update selected
- [x] J10. Library: author page (all items by an author) from the detail panel

## Social / Community (K)
- [=] K1. Message search inside a DM / channel (server-side, paged) (round 1 S-items)
- [=] K2. Pinned messages per channel (server-stored, pin/unpin by mods) (round 1 S-items)
- [=] K3. Slow mode per channel (server-enforced seconds between messages) (round 1 S-items)
- [=] K4. Typing indicator in DMs and channels (round 1 S-items)
- [=] K5. Message reactions summary: hover shows who reacted (round 1 S-items)
- [x] K6. Forum/community: thread bookmarks (local) with a Bookmarks tab
- [x] K7. Server welcome message shown to new members (server-stored, set by owner)
- [x] K8. Friend list: sort/group by online, playing, offline
- [=] K9. Unread jump: "jump to first unread" bar in long channels (round 1 S-items)
- [x] K10. Draft per conversation survives switching (extend community draft to DMs/channels)

## In-game (M) — build + stage, in-game check pending the user
- [=] M1. Practice mode: save/load position at checkpoint (single player only; off in multiplayer) (round 2 I5: F5/F9, off in lobbies)
- [x] M2. Speedrun: per-course personal best table overlay (toggle key)
- [x] M3. Multiplayer: name tags fade with distance + toggle
- [x] M4. Multiplayer: quick chat phrases on number keys while holding a modifier
- [=] M5. Tag mode (one "it", touch to pass, longest not-it wins) on the existing mode framework (round 1 #37)
- [x] M6. Round results screen: MVP per mode (most tags, hill time, fastest lap)
- [x] M7. Input display overlay (keys pressed) for speedrunners, toggle
- [x] M8. Configurable key bindings for the Recharge multiplayer keys (file-based, read on load), resolving the B/V/Y/N/Tab clash risk

## Shell (N)
- [=] N1. Settings: export / import all settings as a file (uses prefsTools backup) (Settings > Appearance already has Export / Import)
- [x] N2. Command palette: recent commands at the top
- [x] N3. Topbar: quick account switcher menu items (profile, settings, sign out) keyboard reachable
- [x] N4. Page zoom shortcuts (Ctrl+= / Ctrl+- / Ctrl+0) tied to the display scale pref
- [x] N5. "Report a bug" helper: opens prefilled text with diagnostics report copied
- [x] N6. Keyboard shortcut sheet lists the round 2–3 shortcuts (generated from commands)
