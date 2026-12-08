---
paths:
  - "next/src/Recharge.App/ui-src/amp/**"
  - "next/src/Recharge.App/ui-src/amp-legacy/**"
  - "app/src/maps/**"
---

# Amplifier editor

- Live editor: `next/src/Recharge.App/ui-src/amp/` (ships with the app; backlog Amplifier items go here). Map document model: `next/src/Recharge.MapDoc`; in-game side: `next/src/Recharge.Module.Maps` (loader rules apply).
- Old editor: `app/src/maps/**` (published alone by `amp-hub.yml` for old installs) and its copy `ui-src/amp-legacy/` (run in the new shell via `host-shim.js`). Don't fix bugs there unless asked.
- `app/tests/amp-*.test.mjs` test the **old** editor only; the new one has no automated tests — verify by building and running the app.
