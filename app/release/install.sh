#!/bin/sh
# Installs this downloaded release: the app and the `brisa` command (macOS and Linux).
set -eu
cd "$(dirname "$0")"

state="$HOME/.cache/brisa"
config="${XDG_CONFIG_HOME:-$HOME/.config}/brisa"
mkdir -p "$state" "$config" "$HOME/.local/bin"

if [ "$(uname -s)" = Darwin ]; then
  # $BRISA_APP, else the app in /Applications (from a .dmg), else yours.
  app=${BRISA_APP:-/Applications/Brisa.app}
  [ -n "${BRISA_APP:-}" ] || [ -d "$app" ] || app="$HOME/Applications/Brisa.app"
  mkdir -p "$(dirname "$app")"
  # macOS keeps permissions for the apps that fit the "designated" rule. Without one of our own it names this
  # exact build, and every update would ask again. The same as in app/install-mac.sh. See docs/mac-permissions.md.
  codesign --force --sign - -r='designated => identifier "dev.pagoru.brisa"' Brisa.app
  rm -rf "$app.new"
  cp -R Brisa.app "$app.new"
  # Not notarized by Apple: without this macOS refuses to open a downloaded app.
  xattr -dr com.apple.quarantine "$app.new" 2>/dev/null || true
  rm -rf "$app"
  mv "$app.new" "$app"
else
  mkdir -p "$HOME/.local/share/brisa"
  cp Brisa.AppImage "$HOME/.local/share/brisa/Brisa.AppImage.new"
  chmod +x "$HOME/.local/share/brisa/Brisa.AppImage.new"
  mv "$HOME/.local/share/brisa/Brisa.AppImage.new" "$HOME/.local/share/brisa/Brisa.AppImage"
  sh desktop.sh brisa.png
fi

cp brisa "$HOME/.local/bin/brisa.new"
chmod +x "$HOME/.local/bin/brisa.new"
mv "$HOME/.local/bin/brisa.new" "$HOME/.local/bin/brisa"

# What `brisa` compares against to find updates.
cp origin "$state/origin"
[ -n "${BRISA_CANARY:-}" ] ||
  GIT_TERMINAL_PROMPT=0 git ls-remote --refs "$(cat origin)" "refs/tags/$(cat version)" 2>/dev/null |
    cut -f1 >"$state/master" || true

# A release install follows releases, unless you already have settings. A canary one (BRISA_CANARY, set by
# `brisa`) changes neither the settings nor the commit it records.
[ -n "${BRISA_CANARY:-}" ] || [ -f "$config/settings.json" ] || printf '{\n  "update.channel": "stable"\n}\n' >"$config/settings.json"

echo "Installed. Run: brisa ."
