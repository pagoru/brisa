#!/bin/sh
# brisa [--no-update] [folder | --temp]
# Opens Brisa at once, and installs a newer one from master in the background for next time.
state="$HOME/.cache/brisa"
app="$HOME/Applications/Brisa.app"
self="$HOME/.local/bin/brisa"
check=yes
folder=

# Builds from its own clone, so no working copy of yours is ever touched.
update() {
  origin=$(cat "$state/origin" 2>/dev/null) || return
  latest=$(GIT_TERMINAL_PROMPT=0 git ls-remote "$origin" refs/heads/master 2>/dev/null | cut -f1)
  [ -n "$latest" ] && [ "$latest" != "$(cat "$state/master" 2>/dev/null)" ] || return
  # A version that did not build is not retried on every launch.
  [ "$latest" != "$(cat "$state/failed" 2>/dev/null)" ] || return
  # One update at a time. A lock this old was left by a build that was killed.
  find "$state/updating" -maxdepth 0 -mmin +60 -exec rmdir {} \; 2>/dev/null
  mkdir "$state/updating" 2>/dev/null || return
  trap 'rmdir "$state/updating"' EXIT
  trap 'exit 130' INT TERM

  exec >"$state/update.log" 2>&1
  echo "$(date): updating to $latest"
  cp "$self" "$state/launcher"
  if (
    [ -d "$state/source/.git" ] || git clone -q "$origin" "$state/source"
    cd "$state/source" &&
      git fetch -q origin master &&
      git checkout -qf --detach FETCH_HEAD &&
      sh app/install-mac.sh
  ); then
    # Keep this launcher if the version just built has an older one.
    grep -q 'update-now' "$self" || cp "$state/launcher" "$self"
    echo "$latest" >"$state/master"
    echo "$(date): updated"
  else
    echo "$latest" >"$state/failed"
    echo "$(date): update failed"
  fi
}

for arg in "$@"; do
  case "$arg" in
    --no-update) check=no ;;
    --update-now) update; exit ;; # what the background check runs
    --temp) folder=--temp ;;
    *) folder=$(cd "$arg" && pwd) || exit 1 ;;
  esac
done

if [ $check = yes ] && [ -d "$state" ]; then
  nohup nice -n 10 sh "$self" --update-now >/dev/null 2>&1 </dev/null &
fi

if [ -n "$folder" ]; then
  exec open -n "$app" --args "$folder"
fi
exec open "$app"
