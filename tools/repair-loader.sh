#!/usr/bin/env bash
# Repairs the loader in the local IGTAP install (IGTAP_DIR) from the staged DLLs in next/src/Recharge.App/loader,
# like the app's Settings > Game > Repair. Run after tools/stage-loader.sh. Refuses while the game is running.
set -euo pipefail
cd "$(dirname "$0")/.."
GAME="${IGTAP_DIR:-}"
if [ -z "$GAME" ] && command -v powershell >/dev/null; then
  GAME=$(powershell -NoProfile -c '[Environment]::GetEnvironmentVariable("IGTAP_DIR","User")' | tr -d '\r')
fi
[ -n "$GAME" ] || { echo "IGTAP_DIR not set" >&2; exit 2; }
dotnet run --project tools/repair-loader -c Release -v q -- "$GAME" next/src/Recharge.App/loader
