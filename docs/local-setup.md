# Local setup

Build and test Recharge on your own machine. CI's exact commands are in `.github/workflows/update-hub.yml`.

## Install

| Tool | Windows | Needed for |
|---|---|---|
| .NET 10 SDK | `winget install Microsoft.DotNet.SDK.10` | the app (`next/`), loader |
| Node LTS | `winget install OpenJS.NodeJS.LTS` | UI build, JS tests |
| Git Bash | comes with Git for Windows | `tools/*.sh` |
| Rust | `winget install Rustlang.Rustup` | only `launcher/` |
| Language servers (Claude Code plugins) | `dotnet tool install -g csharp-ls --version 0.28.0` (0.29.0 package is broken), `npm i -g typescript-language-server`, then `npm i --no-save --no-package-lock "typescript@^6"` in the repo root (TS 7 has no tsserver) | code navigation |

On Linux, install the same via your package manager.

Optional, only to rebuild the in-game loader: point `IGTAP_DIR` at your game folder.

```powershell
setx IGTAP_DIR "C:\Program Files (x86)\Steam\steamapps\common\IGTAP an Incremental Game That's Also a Platformer"
```

## Build and test

From the repo root (Git Bash on Windows):

| What | Command |
|---|---|
| UI | `node next/tools/build-ui.mjs` |
| App | `dotnet publish next/src/Recharge.App -c Release -r win-x64 --self-contained -o next/publish/windows-x64` (Linux: `-r linux-x64 -o next/publish/linux-x64`) |
| Installable folder | `bash tools/build-next-dir.sh --platform windows-x64 --publish next/publish/windows-x64 --out dist/windows-x64` |
| Loader DLLs | `bash tools/stage-loader.sh` (needs the game) |
| JS tests | `node app/tests/<name>.test.mjs` |
| Launcher | `cargo build --release --manifest-path launcher/Cargo.toml` |

Either OS can build both platforms. To run the Linux build from Windows, use WSL.

## Why the game is needed (sometimes)

`Recharge.Loader*`, `Recharge.ModApi` and `Recharge.Module.*` run inside IGTAP and compile against its DLLs, which are not
redistributable. Without the game they compile to nothing and the app ships the prebuilt copies committed in
`next/src/Recharge.App/loader/`. Change any of that code → you need the game, run `tools/stage-loader.sh`, and commit the
DLLs with the source. Everything else builds without it.
