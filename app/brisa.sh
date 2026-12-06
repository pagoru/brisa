#!/bin/sh
# brisa [--no-update] [folder | --temp]
# Installs a newer Brisa from master when there is one, then opens it.
state="$HOME/.cache/brisa"
app="$HOME/Applications/Brisa.app"
self="$HOME/.local/bin/brisa"
check=yes
folder=

for arg in "$@"; do
  case "$arg" in
    --no-update) check=no ;;
    --temp) folder=--temp ;;
    *) folder=$(cd "$arg" && pwd) || exit 1 ;;
  esac
done

# Builds from its own clone, so no working copy of yours is ever touched.
update() {
  origin=$(cat "$state/origin" 2>/dev/null) || return 1
  # Give up after 3 seconds, so being offline never delays the launch for long.
  latest=$(GIT_TERMINAL_PROMPT=0 perl -e 'alarm 3; exec @ARGV' git ls-remote "$origin" refs/heads/master 2>/dev/null | cut -f1)
  [ -n "$latest" ] && [ "$latest" != "$(cat "$state/master" 2>/dev/null)" ] || return 1
  # A version that did not build is not retried on every launch.
  [ "$latest" != "$(cat "$state/failed" 2>/dev/null)" ] || return 1
  mkdir "$state/updating" 2>/dev/null || { echo "Brisa is already updating."; return 1; }
  trap 'rmdir "$state/updating"' EXIT
  trap 'exit 130' INT TERM

  echo "Updating Brisa (this can take a few minutes, Ctrl+C to cancel)..."
  cp "$self" "$state/launcher"
  if (
    [ -d "$state/source/.git" ] || git clone -q "$origin" "$state/source"
    cd "$state/source" &&
      git fetch -q origin master &&
      git checkout -qf --detach FETCH_HEAD &&
      sh app/install-mac.sh
  ) >"$state/update.log" 2>&1; then
    # Keep this launcher if the version just built has one that cannot update.
    grep -q -- --no-update "$self" || cp "$state/launcher" "$self"
    echo "$latest" >"$state/master"
    echo "Updated."
    result=0
  else
    echo "$latest" >"$state/failed"
    echo "Update failed, opening the installed version. Log: $state/update.log"
    result=1
  fi
  rmdir "$state/updating"
  trap - EXIT INT TERM
  return $result
}

new=
if [ $check = yes ] && update; then
  new=-n # a window that is already open still runs the old version
fi

if [ -n "$folder" ]; then
  exec open -n "$app" --args "$folder"
fi
exec open $new "$app"
