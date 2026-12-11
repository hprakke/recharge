---
name: build-app
description: Build the Recharge app (next/) into an installable folder for windows-x64 or linux-x64, matching CI. Use to verify an app or UI change compiles, or to produce a build to run on the host.
---

# Build the app

Setup: `docs/local-setup.md`. Mirrors `.github/workflows/update-hub.yml` (`build-next` job).

1. `node next/tools/build-ui.mjs`
2. `dotnet publish next/src/Recharge.App -c Release -r <rid> --self-contained -o next/publish/<platform>`
   - `<rid>`/`<platform>`: `win-x64`/`windows-x64` (default — the user tests on Windows) or `linux-x64`/`linux-x64`.
3. `bash tools/build-next-dir.sh --platform <platform> --publish next/publish/<platform> --out dist/<platform>`
4. Report the result. Windows build: run `dist\windows-x64\recharge.exe`. Linux build: run it in WSL.

If only checking that code compiles, `dotnet build next/src/Recharge.App` is enough. If loader/module source changed, also use the `stage-loader` skill — the app build only copies the committed DLLs.

## Downloadable setup exe (Windows)

After step 3 for `windows-x64`: `powershell -ExecutionPolicy Bypass -File installer/local-setup/build.ps1` makes
`dist/Recharge-LocalBuild-Setup.exe`, one self-extracting file built with Windows' own IExpress (no NSIS needed). It
installs to `%LOCALAPPDATA%\Recharge-LocalBuild` with "Recharge (local build)" shortcuts and launches it, never touching
the official install. To check it without installing: `Recharge-LocalBuild-Setup.exe /T:<dir> /C /Q` only extracts.
