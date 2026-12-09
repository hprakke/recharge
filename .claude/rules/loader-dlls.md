---
paths:
  - "next/src/Recharge.Loader/**"
  - "next/src/Recharge.Loader.Core/**"
  - "next/src/Recharge.ModApi/**"
  - "next/src/Recharge.Module.*/**"
  - "next/src/Recharge.Core/**"
  - "next/src/Recharge.Link/**"
  - "next/src/Recharge.MapDoc/**"
  - "next/src/Recharge.Net/**"
---

# Loader code ships as committed DLLs

These projects run inside IGTAP and compile against the game's DLLs; without the game they compile nothing, so CI cannot build them. What ships is `next/src/Recharge.App/loader/*.dll`.

- After changing any of this source, run the `stage-loader` skill (`tools/stage-loader.sh`, needs the game mounted via `IGTAP_DIR`) and commit the DLLs in the same commit as the source.
- If the game isn't available, say so: the change will not reach users until someone stages it. Never commit source-only loader changes silently (commit 7f38ce3 fixed exactly that).
- `Recharge.Core`/`Link`/`MapDoc`/`Net` are also used by the app itself, but their loader copies still need restaging.
