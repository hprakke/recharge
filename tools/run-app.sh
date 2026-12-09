#!/usr/bin/env bash
# run-app.sh - Linux counterpart of run-app.ps1: build the app (next/) and take a snapshot of a route with the app's
# built-in --snapshot mode (WebKitGTK has no remote-debugging port, so there is no live devtools.js session on Linux).
#
#   tools/run-app.sh shot <out.png> [--route '#/settings'] [--js '<js>'] [--size 1280x800] [--real-data] [--no-build]
#       loads the route, runs --js (its effect on document.title is printed: set document.title to report DOM state),
#       saves a PNG of the window and exits.
#   tools/run-app.sh open [--route ...] [--real-data] [--no-build]
#       opens the app normally with the WebKit inspector enabled (right-click > Inspect), for manual checks.
#
# Data is isolated in .run-app/data unless --real-data. Dev builds (bin/) never self-update.
# Needs: .NET 10 SDK, Node, libwebkit2gtk-4.1 and a display (X11/Wayland; WSLg works).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$root/.run-app"
mode="${1:-}"; shift || true
out="" route="" js="" size="" real=0 build=1
if [ "$mode" = "shot" ]; then out="${1:-}"; shift || true; [ -n "$out" ] || { echo "shot needs an output .png" >&2; exit 2; }; fi
while [ $# -gt 0 ]; do
  case "$1" in
    --route) route="$2"; shift 2 ;;
    --js) js="$2"; shift 2 ;;
    --size) size="$2"; shift 2 ;;
    --real-data) real=1; shift ;;
    --no-build) build=0; shift ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
case "$mode" in shot|open) ;; *) echo "usage: run-app.sh shot <out.png> [...] | open [...]" >&2; exit 2 ;; esac

proj="$root/next/src/Recharge.App"
if [ "$build" = 1 ]; then
  node "$root/next/tools/build-ui.mjs"
  dotnet build "$proj" -c Debug -r linux-x64 -v q -nologo
fi
exe="$proj/bin/Debug/net10.0/linux-x64/Recharge.App"
[ -x "$exe" ] || { echo "no build at $exe (run without --no-build)" >&2; exit 1; }

mkdir -p "$work"
export RECHARGE_NO_UPDATE=1
if [ "$real" = 0 ]; then export RECHARGE_NEXT_DATA="$work/data"; mkdir -p "$RECHARGE_NEXT_DATA"; fi

args=()
[ -n "$route" ] && args+=(--route "$route")
if [ "$mode" = "shot" ]; then
  case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
  args+=(--snapshot "$out" --timeout 30)
  [ -n "$size" ] && args+=(--size "$size")
  [ -n "$js" ] && args+=(--eval-js "$js")
  "$exe" "${args[@]}"
  echo "saved $out"
else
  RECHARGE_DEVTOOLS=1 "$exe" "${args[@]}"
fi
