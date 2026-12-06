#!/bin/sh
# Installs this downloaded release: the app and the `brisa` command (macOS and Linux).
set -eu
cd "$(dirname "$0")"

state="$HOME/.cache/brisa"
config="${XDG_CONFIG_HOME:-$HOME/.config}/brisa"
mkdir -p "$state" "$config" "$HOME/.local/bin"

if [ "$(uname -s)" = Darwin ]; then
  mkdir -p "$HOME/Applications"
  rm -rf "$HOME/Applications/Brisa.app.new"
  cp -R Brisa.app "$HOME/Applications/Brisa.app.new"
  # Not notarized by Apple: without this macOS refuses to open a downloaded app.
  xattr -dr com.apple.quarantine "$HOME/Applications/Brisa.app.new" 2>/dev/null || true
  rm -rf "$HOME/Applications/Brisa.app"
  mv "$HOME/Applications/Brisa.app.new" "$HOME/Applications/Brisa.app"
else
  mkdir -p "$HOME/.local/share/brisa"
  cp Brisa.AppImage "$HOME/.local/share/brisa/Brisa.AppImage.new"
  chmod +x "$HOME/.local/share/brisa/Brisa.AppImage.new"
  mv "$HOME/.local/share/brisa/Brisa.AppImage.new" "$HOME/.local/share/brisa/Brisa.AppImage"
fi

cp brisa "$HOME/.local/bin/brisa.new"
chmod +x "$HOME/.local/bin/brisa.new"
mv "$HOME/.local/bin/brisa.new" "$HOME/.local/bin/brisa"

# What `brisa` compares against to find updates.
cp origin "$state/origin"
GIT_TERMINAL_PROMPT=0 git ls-remote --refs "$(cat origin)" "refs/tags/$(cat version)" 2>/dev/null |
  cut -f1 >"$state/master" || true

# A release install follows releases, unless you already have settings.
[ -f "$config/settings.json" ] || printf '{\n  "update.channel": "stable"\n}\n' >"$config/settings.json"

echo "Installed. Run: brisa ."
