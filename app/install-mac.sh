#!/bin/sh
# Builds Brisa, installs it into ~/Applications and adds the `brisa` command.
set -eu
cd "$(dirname "$0")/.."

deno install
deno task tauri build --bundles app

mkdir -p "$HOME/Applications" "$HOME/.local/bin"
rm -rf "$HOME/Applications/Brisa.app"
cp -R app/core/target/release/bundle/macos/Brisa.app "$HOME/Applications/"

cat > "$HOME/.local/bin/brisa" <<'LAUNCHER'
#!/bin/sh
# brisa            opens Brisa on the last project
# brisa <folder>   opens that folder in a new window
if [ $# -eq 0 ]; then
  exec open "$HOME/Applications/Brisa.app"
fi
folder=$(cd "$1" && pwd) || exit 1
exec open -n "$HOME/Applications/Brisa.app" --args "$folder"
LAUNCHER
chmod +x "$HOME/.local/bin/brisa"

echo "Installed. Run: brisa ."
