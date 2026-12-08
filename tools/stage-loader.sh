#!/usr/bin/env bash
# stage-loader.sh - rebuild the in-game loader + built-in modules against the real game and copy the DLLs into
# next/src/Recharge.App/loader/, which is what ships (CI has no game, so it cannot build them - see .claude/rules/loader-dlls.md).
#
#   tools/stage-loader.sh [--game-managed <IGTAPfullGame_Data/Managed dir>]
#
# Game location: --game-managed, else $IGTAP_DIR/IGTAPfullGame_Data/Managed, else the default Steam path for this OS.
# Refuses to run without the game: the projects would compile to empty DLLs and those would get staged.
# Windows: run from Git Bash.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
game_name="IGTAP an Incremental Game That's Also a Platformer"
if [ -n "${IGTAP_DIR:-}" ]; then
  managed="$IGTAP_DIR/IGTAPfullGame_Data/Managed"
elif [ -n "${WINDIR:-}" ]; then
  managed="C:/Program Files (x86)/Steam/steamapps/common/$game_name/IGTAPfullGame_Data/Managed"
else
  managed="$HOME/.local/share/Steam/steamapps/common/$game_name/IGTAPfullGame_Data/Managed"
fi
while [ $# -gt 0 ]; do
  case "$1" in
    --game-managed) managed="$2"; shift 2 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
[ -f "$managed/UnityEngine.CoreModule.dll" ] || {
  echo "game not found at: $managed" >&2
  echo "set IGTAP_DIR to the game folder, or pass --game-managed" >&2
  exit 1
}

dest="$root/next/src/Recharge.App/loader"
dotnet build "$root/next/src/Recharge.Loader" -c Release -p:GameManagedDir="$managed"
out="$root/next/src/Recharge.Loader/bin/Release/netstandard2.1"

for f in "$dest"/*.dll; do
  name="$(basename "$f")"
  [ -f "$out/$name" ] || { echo "missing build output: $out/$name" >&2; exit 1; }
  cp "$out/$name" "$f"
done
for f in "$out"/Recharge.*.dll; do
  [ -f "$dest/$(basename "$f")" ] || echo "note: $(basename "$f") is built but not staged - add it to $dest if it must ship"
done
git -C "$root" status --short -- "$dest"
