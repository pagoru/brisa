#!/bin/sh
# brisa [--no-update] [folder | --temp]
# Opens a new Brisa window at once, and installs a newer version in the background for next time.
state="$HOME/.cache/brisa"
if [ "$(uname -s)" = Darwin ]; then
  app="$HOME/Applications/Brisa.app"
  package=brisa-macos.tar.gz
  build=app/install-mac.sh
else
  app="$HOME/.local/share/brisa/Brisa.AppImage"
  package=brisa-linux-x64.tar.gz
  build=app/install-linux.sh
fi
self="$HOME/.local/bin/brisa"
check=yes
force=no
folder=

# Whether settings.json sets "$1" to the JSON value "$2". Commented lines do not count.
setting_is() {
  grep -v '^[[:space:]]*//' "${XDG_CONFIG_HOME:-$HOME/.config}/brisa/settings.json" 2>/dev/null |
    grep -q "\"$1\"[[:space:]]*:[[:space:]]*$2"
}

# Downloads the file "$2" of the release "$1" into the folder "$3". `gh` also reads private repositories.
download() {
  repo=$(sed -e 's#.*github\.com[:/]##' -e 's#\.git$##' "$state/origin")
  if command -v gh >/dev/null 2>&1 && gh release download "$1" -R "$repo" -p "$2" -D "$3"; then
    return 0
  fi
  curl -fsSL -o "$3/$2" "https://github.com/$repo/releases/download/$1/$2"
}

# Stable installs the files of a release. Canary builds master from its own clone, so no working
# copy of yours is ever touched.
update() {
  # Asked for by name, it runs with automatic updates off and retries what failed.
  [ $force = no ] && setting_is update.auto false && return
  origin=$(cat "$state/origin" 2>/dev/null) || return
  # Canary is the tip of master, stable the highest version tag.
  channel=canary
  pattern=refs/heads/master
  if setting_is update.channel '"stable"'; then
    channel=stable
    pattern='refs/tags/v*'
  fi
  found=$(GIT_TERMINAL_PROMPT=0 git ls-remote --refs --sort=-v:refname "$origin" "$pattern" 2>/dev/null | head -n 1)
  latest=$(echo "$found" | cut -f1)
  ref=$(echo "$found" | cut -f2)
  [ -n "$latest" ] || return
  [ $force = yes ] || [ "$latest" != "$(cat "$state/master" 2>/dev/null)" ] || return
  # A version that did not build is not retried on every launch.
  [ $force = yes ] || [ "$latest" != "$(cat "$state/failed" 2>/dev/null)" ] || return
  # One update at a time. A lock this old was left by a build that was killed.
  find "$state/updating" -maxdepth 0 -mmin +60 -exec rmdir {} \; 2>/dev/null
  mkdir "$state/updating" 2>/dev/null || return
  trap 'rmdir "$state/updating"' EXIT
  trap 'exit 130' INT TERM

  exec >"$state/update.log" 2>&1
  echo "$(date): updating to $ref ($latest)"
  cp "$self" "$state/launcher"
  if [ $channel = stable ]; then
    rm -rf "$state/release"
    mkdir -p "$state/release"
    # The release appears a while after its tag. Until then, try again next time.
    download "${ref#refs/tags/}" "$package" "$state/release" || {
      echo "$(date): no release files yet"
      return
    }
  fi
  if (
    if [ $channel = stable ]; then
      cd "$state/release" && tar -xzf "$package" && sh install.sh
      exit
    fi
    [ -d "$state/source/.git" ] || git clone -q "$origin" "$state/source"
    cd "$state/source" &&
      git fetch -q origin "$ref" &&
      git checkout -qf --detach FETCH_HEAD &&
      sh "$build"
  ); then
    # Keep this launcher if the version just built has an older one.
    grep -q 'update.channel' "$self" || cp "$state/launcher" "$self"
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
    --force-update) force=yes; update; exit ;; # Settings > Updates > Update now
    --temp) folder=--temp ;;
    *) folder=$(cd "$arg" && pwd) || exit 1 ;;
  esac
done

if [ $check = yes ] && [ -d "$state" ]; then
  nohup nice -n 10 sh "$self" --update-now >/dev/null 2>&1 </dev/null &
fi

# A new window every time, also while Brisa is running.
if [ "$(uname -s)" != Darwin ]; then
  nohup "$app" ${folder:+"$folder"} >/dev/null 2>&1 </dev/null &
elif [ -n "$folder" ]; then
  exec open -n "$app" --args "$folder"
else
  exec open -n "$app"
fi
