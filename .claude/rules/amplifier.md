---
paths:
  - "next/src/Recharge.App/ui-src/amp/**"
  - "next/src/Recharge.App/ui-src/amp-legacy/**"
  - "app/src/maps/**"
---

# Amplifier editor

- Live editor: `next/src/Recharge.App/ui-src/amp/` (ships with the app; backlog Amplifier items go here). Map document model: `next/src/Recharge.MapDoc`; in-game side: `next/src/Recharge.Module.Maps` (loader rules apply).
- Old editor: `app/src/maps/**` (published alone by `amp-hub.yml` for old installs) and its copy `ui-src/amp-legacy/` (run in the new shell via `host-shim.js`). Don't fix bugs there unless asked.
- `app/tests/amp-*.test.mjs` test the **old** editor only. The new editor's pure logic (autosave, clipboard, stats, validation, templates, minimap, collab session, measure, snap, group transform, notes, best times, death heatmap, version history, select-by-kind) is tested in `tests/ui/amp*.test.mjs`; its DOM still needs a run in the app (the editor is beta-gated: on a stable build, stub `updates.status` to `channel: 'beta'` through devtools rather than switching channel).
