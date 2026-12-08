#!/bin/sh
# Puts Brisa in the applications menu (Linux). The entry runs the `brisa` command, so opening it
# there updates like the command does. "$1" is the icon.
set -eu
share="$HOME/.local/share/brisa"
applications="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$share" "$applications"
cp "$1" "$share/brisa.png"

cat >"$applications/brisa.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Brisa
Comment=Code editor
Exec="$HOME/.local/bin/brisa"
Icon=$share/brisa.png
Terminal=false
Categories=Development;IDE;
StartupWMClass=brisa
ENTRY

# Most desktops notice by themselves.
update-desktop-database "$applications" 2>/dev/null || true
