# Overnight 100 — features, modes and polish

Self-directed list (user asleep, "keep adding features"). Rules: local only, no pushes, no live hub writes, no game
runs. Every item gets a unit test or a local app check. Status: `[ ]` todo, `[x]` done (commit), `[=]` already
existed, `[-]` dropped (reason).

## Amplifier editor (A)
- [x] A1. Autosave drafts every 30 s to local storage, with a "Recover unsaved map?" prompt after a crash
- [x] A2. Minimap overlay (toggle M) showing the whole map and the camera box; click to jump
- [x] A3. Keyboard shortcut sheet (`?`) listing every editor key
- [x] A4. Copy / cut / paste a selection between maps (Ctrl+C/X/V, app clipboard)
- [x] A5. Export the current view or whole map as PNG
- [x] A6. Map statistics panel: tiles, spikes, triggers, movers, estimated size
- [x] A7. Map validation: warnings for no spawn, no finish, unreachable triggers, overlapping movers
- [x] A8. Recent maps list on the editor start screen
- [x] A9. Grid toggle and grid opacity setting
- [x] A10. Zoom presets (fit map, 100 %, 200 %) and zoom readout
- [=] A11. Cursor tile coordinate readout in the status bar
- [x] A12. Layer visibility toggles (tiles / deco / triggers / movers)
- [x] A13. Duplicate-in-place for selections (Ctrl+D)
- [x] A14. Undo history list (click to jump back)
- [x] A15. Map templates for new maps (empty, flat floor, boxed room)
- [x] A16. Co-edit: chat line inside a co-editing room
- [x] A17. Co-edit: follow a peer's camera
- [x] A18. Co-edit: room code copy button and QR-free join link

## Library (L)
- [x] L1. Favourites (star an item; Favourites chip)
- [x] L2. Recently viewed strip at the top of the Library
- [x] L3. Grid density toggle (compact / comfortable)
- [x] L4. List view (rows instead of cards)
- [x] L5. Sort by author
- [x] L6. Author filter (click an author name to filter)
- [x] L7. "Update all" button when updates are available
- [-] L8. Disk usage of installed items in the summary
- [x] L9. Uninstall several items at once from the queue
- [x] L10. Keyboard grid navigation (arrows + Enter to open)
- [x] L11. Remember sort per tab
- [x] L12. Random pick button ("Surprise me") for maps
- [x] L13. Tag chips from item descriptions (#tag) as filters
- [x] L14. Item detail: copy share link
- [x] L15. Item detail: "More by this author" row

## Home (H)
- [x] H1. Greeting by time of day with the username
- [x] H2. Play streak / last played map card
- [-] H3. "Continue editing" card for the last Amplifier map
- [x] H4. Friends online card
- [x] H5. Tip of the day (rotating tips about Recharge features)
- [x] H6. Hub stats line (maps / mods / skins counts)
- [x] H7. Dismissible home cards (remembered)
- [x] H8. Quick actions row (New map, Upload, Open game folder)

## Community / social (S)
- [x] S1. Message search inside a conversation
- [x] S2. Pinned messages per channel (server side + UI)
- [x] S3. Message reactions summary tooltip (who reacted)
- [x] S4. Slow mode per channel (moderator setting, server enforced)
- [x] S5. Word filter per server (moderator list, server enforced)
- [=] S6. Member list grouping by role
- [x] S7. Typing indicator text for several typers ("A and B are typing")
- [=] S8. Draft per conversation kept when switching
- [x] S9. Jump to first unread message
- [x] S10. Mark all conversations read
- [x] S11. Relative timestamps with full date on hover
- [x] S12. Mute a conversation (no alerts)
- [x] S13. Server invite expiry choices
- [x] S14. Forum: sort threads by newest / most replies / last activity
- [x] S15. Forum: draft saving for new threads
- [x] S16. Friends: sort and filter by online
- [=] S17. Players list: search by name
- [x] S18. Server audit: moderation log filter by action
- [x] S19. Message edit history ("edited" tooltip with time)
- [x] S20. Announcement channel type (only moderators post)

## Profiles (P)
- [x] P1. More frame patterns (zigzag, dotted, double)
- [x] P2. Name gradient direction option (horizontal / diagonal / vertical)
- [x] P3. Profile badges for roles (moderator, map maker with N maps)
- [=] P4. Profile "About" field length counter
- [x] P5. Random look button in the profile editor
- [x] P6. Profile look presets (save / load your own looks locally)
- [x] P7. Banner colour picker preview swatches
- [x] P8. Share profile link button

## Settings / shell (G)
- [x] G1. Accent colour choice (green / blue / magenta / orange)
- [x] G2. UI scale setting (90–125 %)
- [x] G3. Command palette (Ctrl+K: jump to any page / action)
- [x] G4. Settings search
- [x] G5. Export / import app settings to a file
- [x] G6. Reset a settings section to defaults
- [x] G7. Compact sidebar labels option
- [x] G8. Toast history (bell shows recent toasts)
- [x] G9. High-contrast mode
- [x] G10. Font choice (pixel / system)
- [x] G11. Startup page choice (Home / Library / Amplifier / Community)
- [x] G12. Keyboard shortcut list page in Settings

## DOTnet modes and net logic (D) — game-independent logic + tests only, in-game check pending the user
- [x] D1. King of the Hill scoring rules (Recharge.Net)
- [x] D2. Race mode: checkpoint order and split times
- [x] D3. Ranked: placement matches (first 5 games weigh double)
- [x] D4. Ranked: season reset rule (soft reset toward the middle)
- [x] D5. Ranked: rank decay after inactivity
- [x] D6. Lobby: map vote tally with tie-break
- [x] D7. Lobby: team balancer by rating
- [x] D8. Spectator queue order
- [x] D9. Infection mode rules (tag variant: tagged players stay tagged)
- [x] D10. Match summary model (MVP, longest streak)

## Social server (V)
- [x] V1. Rate-limit friendly error messages with retry-after
- [=] V2. Server icon letters fallback (two initials)
- [x] V3. Channel topic field
- [x] V4. Server member count in the server list
- [x] V5. Health endpoint with uptime and counts
- [x] V6. Data compaction for jsonl stores on start
- [x] V7. Moderation: bulk delete last N messages of a user
- [x] V8. Moderation: warn action (logged, shown to the user)
- [x] V9. Invite usage count limits

## In-game (I) — added on request; code + build + stage + repair, game run waits for the user
- [-] I1. In-game toast when a friend comes online (Recharge.Module.Net)
- [x] I2. Speedrun timer overlay toggle with split per map (Loader UI)
- [x] I3. Ranked: rank badge next to names in the lobby panel
- [x] I4. Battle Royale: shrinking zone warning text and countdown
- [x] I5. Practice mode: save/load position hotkeys (F5/F9) when not in multiplayer
- [x] I6. Lobby panel: ping column
- [x] I7. Map-end results screen for multiplayer races
- [x] I8. FPS / ping corner readout toggle

## Glyphs (requested)
- [x] Y1. Redesign every glyph to be simple and easy to understand (icons.ts set + kind tiles)

## Notes
- D and I items: built against the game and the DLLs restaged, with **in-game checks pending the user**. Risks to check first: race checkpoints (each course's end gate), and F5/F7/F8/F9 clashing with game bindings.
- I1 dropped: Module.Net gets no presence data from the app link.
- L8 dropped: installed data has no sizes. H3 dropped: the Amplifier kept no last-map record (A8 recent maps now exists, so H3 could use it later).
- Social server features (pins, slow mode, word filter, invites, announcements, warn, amp chat) need the social server redeployed before real users see them.
- S14 "Most replies" re-sorts each forum page locally; the hub (separate repo) has no such order.
