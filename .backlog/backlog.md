# Backlog

Numbers are stable IDs: refer to items by number in branches, commits and PRs. `[ ]` open · `[x]` shipped (set after the PR merges). In progress = an `items/<#>-<slug>/` folder exists on a branch; fix branches don't edit this file. See `README.md`.

**Where things live:** Amplifier = `next/src/Recharge.App/ui-src/amp/` (new editor, actively developed; `app/src/maps` + `ui-src/amp-legacy` are the old editor). Social (DMs, servers, voice) = `next/src/Recharge.Server`. Update hub, library, accounts, uploads = separate `recharge-hub` repo (not here) — items 26/27 likely live there.

## In-game / loader (needs the game, `stage-loader`, in-game testing)

Bugs
- [ ] 3. Fix DOTnet and Skinmod menu
- [ ] 4. Fix DOTnet co-op
- [ ] 5. Fix DOTnet skins not loading and rendering unless the skin is downloaded — context: a23f0ad (Juke) fixed sheet detection for guide-less 9×6 sheets in the same SkinController load path; not this bug
- [ ] 6. Fix DOTnet loading wrong ability indicators
- [ ] 7. Fix profile pictures not showing in DOTnet (next to player name)

Have profile picture appear above player, with it and name gradient appearing in chat box
Make an allblack skin forced to players with missingskin
Make the profile picture support the profile frames from recharge
Make the gradient name support the animations and glints to the gradient from recharge
all should function the same above the player and in the chatbox at the same time

Features
- [ ] 28. Custom DOTnet invites
- [ ] 37. Hide and seek / tag game modes in DOTnet

## Amplifier

Bugs
- [ ] 2. Fix Amplifier
- [ ] 22. Loading maps into Amplifier only loads triggers and nothing else
- [ ] 24. Amplifier double-loads the industrial door closing animation when clicking Test in game
- [ ] 36. Fix zip movers (omnidirectional / curve / path follow / timing)
- [ ] 42. Map preview renders must render backgrounds as well

Features
- [ ] 19. Spike recolouring
- [ ] 20. Custom tilesets
- [ ] 21. Unify moss and industrial tile sizes
- [ ] 23. Rebuild base game map so Amplifier can load it without performance issues
- [ ] 33. Trigger system
- [ ] 34. Live editing while in playtest mode
- [ ] 35. Enable wallclips for playtest

Large
- [ ] 18. ReNode — custom Amplifier node system for custom functions and features
- [ ] 29. Multiplayer Amplifier
- [ ] 30. Collaborative maps (multiple authors)

## App UI (`next/src/Recharge.App/ui-src`)

Bugs
- [x] 8. Update redirect (mods, skins, maps) only goes to maps updates, not the relevant one — fixed upstream in df38cd1 (Home "Update all"); verified, record on branch `fix/8-update-redirect`
- [ ] 9. New hub usernames default to green instead of white
- [ ] 11. Settings icon is weirdly shaped
- [ ] 17. Playlist errors
- [ ] 25. Save file rename box overflows the tile borders
- [ ] 43. Home "Updates available" card: skin and background rows read "? → 1.0.0". They're tracked by revision, but the label (`pages/home.ts` `miniRow(...)` call in the updates strip, ~line 400) uses revision only for maps, so it should read "Revision 0 → 1". Found during #8; repro: `.backlog/items/8-update-redirect/fake-updates.js` (on `fix/8-update-redirect`)
- [ ] 32. Forum issues (misc.)

Features
- [ ] 1. Skin template export button
- [ ] 10. Update the Recharge notebook
- [ ] 13. Message notifications as Windows/Linux system notifications (toggle)
- [ ] 31. Animated Recharge menu navigation
- [ ] 38. More name gradient options
- [ ] 39. Unify library for quicker navigation
- [ ] 40. Refactor home menu for better use of space
- [ ] 41. Glyph-only navigation for non-English users

Redesigns
- [ ] 12. Redesign all miniature icons
- [ ] 14. Redesign all profile ornaments
- [ ] 15. Remake profile frames to be modular and cleaner
- [ ] 16. Merge settings pages into one with modular dropdowns

## Server / hub

- [ ] 26. Redesign mod review system
- [ ] 27. Moderator system
