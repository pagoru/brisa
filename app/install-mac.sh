#!/bin/sh
# Builds Brisa, installs it into ~/Applications and adds the `brisa` command.
set -eu
cd "$(dirname "$0")/.."

state="$HOME/.cache/brisa"
mkdir -p "$state" "$HOME/Applications" "$HOME/.local/bin"
# One build cache for manual installs and updates.
export CARGO_TARGET_DIR="$state/target"

deno install
deno task tauri build --bundles app

# Copy first, then swap, so the app is only missing for an instant.
rm -rf "$HOME/Applications/Brisa.app.new"
cp -R "$CARGO_TARGET_DIR/release/bundle/macos/Brisa.app" "$HOME/Applications/Brisa.app.new"
rm -rf "$HOME/Applications/Brisa.app"
mv "$HOME/Applications/Brisa.app.new" "$HOME/Applications/Brisa.app"

# Replace the launcher in one step: it may be the script that is running this.
cp app/brisa.sh "$HOME/.local/bin/brisa.new"
chmod +x "$HOME/.local/bin/brisa.new"
mv "$HOME/.local/bin/brisa.new" "$HOME/.local/bin/brisa"

# What `brisa` compares against to find updates.
git remote get-url origin >"$state/origin"
git fetch -q origin master 2>/dev/null || true
git rev-parse origin/master >"$state/master"

echo "Installed. Run: brisa ."
