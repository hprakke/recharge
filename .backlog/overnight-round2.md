# Round 2 — more features

Same rules as round 1 (local only, no live writes, no game runs, tests for every item). Status: `[ ]` todo, `[x]` done,
`[=]` already existed, `[-]` dropped (reason).

## Amplifier (B)
- [ ] B1. Measure tool: drag to see distance in tiles (dx, dy, length)
- [ ] B2. Snap-to-grid toggle for free-placed objects
- [ ] B3. Rotate / flip a selection (where the content supports it)
- [ ] B4. Editor-only note pins on the map (not exported to the game)
- [ ] B5. Brush ghost preview under the cursor before placing
- [ ] B6. Map info editor: description and #tags with a live library-card preview
- [ ] B7. Playtest: course timer and best time per course (kept per map)
- [ ] B8. Playtest: death markers heatmap overlay
- [ ] B9. Local version history: last 20 saves with restore
- [ ] B10. Select-all-of-kind (all spikes, all triggers…)

## Library / Home (C)
- [x] C1. Collections: make named lists of items, add/remove from the detail panel
- [x] C2. "Played" mark and a personal 1–5 star rating, kept locally
- [x] C3. Item detail: what changed between installed and hub version (version, date, size)
- [x] C4. Offline banner and last-known lists when the hub can't be reached
- [x] C5. Home: "What's new in Recharge" card from the changelog
- [x] C6. Home: featured map of the week (seeded by ISO week)
- [x] C7. Modpack share code: export installed mods/skins as a code, import shows what to install
- [-] C8. Library: sort by "recently installed"
- [x] C9. Library: hide items (not interested), with a "Show hidden" toggle
- [x] C10. Detail panel: keyboard next/previous item (J/K)

## Social (E)
- [ ] E1. Emoji picker: recently used row
- [ ] E2. Click a reply quote to jump to and highlight the original
- [ ] E3. Basic formatting in messages: **bold**, *italic*, `code`, code blocks, spoilers
- [ ] E4. Hub item links in messages render as item cards
- [ ] E5. Polls in channels and groups (server-stored, one vote each, change vote)
- [ ] E6. Events in servers: title, time, RSVP going/maybe
- [ ] E7. Private notes on a user (kept locally)
- [ ] E8. Block a user: their DMs and friend requests are refused (server-side)
- [ ] E9. Custom status text with optional expiry
- [ ] E10. Channel categories collapse, remembered per server

## In-game (F) — built + staged, in-game check pending the user
- [x] F1. Emote wheel (hold a key, pick an emote shown over your head to others)
- [x] F2. Event feed for Battle Royale / Infection / KotH (who got whom, who took the hill)
- [x] F3. Tab player-list overlay with ping, rank and score
- [x] F4. Host settings: round time, zone speed, KotH target, race laps
- [x] F5. Spectator camera: cycle through live players
- [x] F6. Split comparison against your best (green ahead / red behind) on the speedrun timer
- [x] F7. Lobby chat timestamps toggle
- [x] F8. Ready-check before a round starts

## App shell (H)
- [x] H1. First-launch tour (a few highlighted steps, skippable, never again once done)
- [=] H2. "What's new in this build" modal summarising the latest features, shown once per build
- [x] H3. Diagnostics page: app/engine versions, game path, loader status, copy report
- [x] H4. Offline indicator in the topbar
- [x] H5. UI sounds toggle (tiny synthesized clicks, off by default)
- [x] H6. Window title shows the page and unread count
- [x] H7. Notification bell: filter by kind
- [x] H8. Visible focus ring polish for keyboard users across buttons, cards and tabs
