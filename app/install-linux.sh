#!/bin/sh
# Builds Brisa from this checkout, and installs the app and the `brisa` command (Linux).
set -eu
cd "$(dirname "$0")/.."

state="$HOME/.cache/brisa"
share="$HOME/.local/share/brisa"
mkdir -p "$state" "$share" "$HOME/.local/bin"
export CARGO_TARGET_DIR="$state/target"

deno install
rm -rf "$CARGO_TARGET_DIR/local/bundle/appimage"
deno task tauri build --bundles appimage --config '{"build":{"beforeBuildCommand":"deno task build:fast"}}' -- --profile local

cp "$CARGO_TARGET_DIR"/local/bundle/appimage/*.AppImage "$share/Brisa.AppImage.new"
chmod +x "$share/Brisa.AppImage.new"
mv "$share/Brisa.AppImage.new" "$share/Brisa.AppImage"

# Replace the launcher in one step: it may be the script that is running this.
cp app/brisa.sh "$HOME/.local/bin/brisa.new"
chmod +x "$HOME/.local/bin/brisa.new"
mv "$HOME/.local/bin/brisa.new" "$HOME/.local/bin/brisa"
sh app/release/desktop.sh app/core/icons/128x128@2x.png

git remote get-url origin >"$state/origin"
git fetch -q origin master 2>/dev/null || true
git rev-parse origin/master >"$state/master"

echo "Installed. Run: brisa ."
