---
name: stage-loader
description: Rebuild the in-game loader/module DLLs against IGTAP and stage them into next/src/Recharge.App/loader/. Use after any change under next/src/Recharge.Loader*, Recharge.ModApi, Recharge.Module.*, or their dependencies, before committing.
---

# Stage the loader DLLs

Setup: `docs/local-setup.md`. Needs the game: `IGTAP_DIR` set, or pass `--game-managed`.

1. Run `bash tools/stage-loader.sh`.
   - "game not found" → stop and ask the user for the game path (or to set `IGTAP_DIR`). Do not commit the source change as if it ships.
   - A build error → fix it; warnings are errors in `next/`.
2. Check the printed `git status`: every project you changed should show its DLL as modified. A changed project with an unchanged DLL means a stale build — investigate.
3. A "built but not staged" note means a new `Recharge.*` assembly; ask the user whether it ships before adding it.
4. Put the new DLLs in the local game: `bash tools/repair-loader.sh` (same Patcher.Repair as the app's Settings > Game > Repair;
   refuses while IGTAP runs, exit 0 = installed). Never copy DLLs into the game's Managed folder by hand: the install
   record's hashes then mark the loader Broken. The user's app compares against its own `bin/.../loader` copy, so
   copy the staged ModApi/Module DLLs there too when their app is running, or it reports "differs".
5. Commit the DLLs together with the source change.
