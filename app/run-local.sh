#!/bin/sh
# run-local.sh [folder | --temp]
# Builds this checkout as it is, uncommitted changes included, and runs it here (Linux, macOS).
# Installs nothing. Ctrl+C stops it. Without a folder it opens the last project.
set -eu

# A folder is relative to where you are, not to the checkout.
folder=${1:-}
case "$folder" in
  "" | --temp) ;;
  -*) sed -n '2,4s/^# //p' "$0"; exit 1 ;;
  *) folder=$(cd "$folder" && pwd) ;;
esac

cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="$PWD/app/core/target"

deno install
# With an identifier of its own it opens next to an installed Brisa, which would otherwise take the launch.
# Settings are shared with it; the rest of its data is not.
deno task tauri build --debug --no-bundle \
  --config '{"identifier":"dev.pagoru.brisa.local","build":{"beforeBuildCommand":"deno task build:fast"}}'

exec "$CARGO_TARGET_DIR/debug/brisa" ${folder:+"$folder"}
