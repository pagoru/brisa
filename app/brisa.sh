#!/bin/sh
# brisa [--no-update] [folder | --temp]
# brisa --install <commit hash>   builds that commit here and installs it, then exits
# Opens a new Brisa window at once, and installs a newer version in the background for next time.
state="$HOME/.cache/brisa"
if [ "$(uname -s)" = Darwin ]; then
  # The app to open and replace: the one that asked, else the one a .dmg installs, else yours.
  app=${BRISA_APP:-/Applications/Brisa.app}
  [ -n "${BRISA_APP:-}" ] || [ -d "$app" ] || app="$HOME/Applications/Brisa.app"
  export BRISA_APP="$app"
  package=brisa-macos.tar.gz
  build=app/install-mac.sh
else
  app="$HOME/.local/share/brisa/Brisa.AppImage"
  package=brisa-linux-x64.tar.gz
  build=app/install-linux.sh
  # The applications menu starts this with a short PATH, and a canary build needs these.
  export PATH="$PATH:$HOME/.deno/bin:$HOME/.cargo/bin:$HOME/.local/bin"
fi
self="$HOME/.local/bin/brisa"
check=yes
force=no
folder=

# Whether the settings give "$1" the JSON value "$2". Commented lines do not count, and
# settings.local.json wins.
setting_is() {
  for file in settings.local.json settings.json; do
    line=$(grep -v '^[[:space:]]*//' "${XDG_CONFIG_HOME:-$HOME/.config}/brisa/$file" 2>/dev/null |
      grep "\"$1\"[[:space:]]*:") || continue
    echo "$line" | grep -q "\"$1\"[[:space:]]*:[[:space:]]*$2"
    return
  done
  return 1
}

# Downloads the file "$2" of the release "$1" into the folder "$3". `gh` also reads private repositories.
download() {
  repo=$(sed -e 's#.*github\.com[:/]##' -e 's#\.git$##' "$state/origin")
  if command -v gh >/dev/null 2>&1 && gh release download "$1" -R "$repo" -p "$2" -D "$3"; then
    return 0
  fi
  curl -fsSL -o "$3/$2" "https://github.com/$repo/releases/download/$1/$2"
}

# Finds the commit "$1" (a hash prefix) in a clone of its own: sets $latest and $source, or says why not.
# Only what is on a branch or a release of the repository: anyone can offer commits from a fork.
get_commit() {
  needs=
  command -v deno >/dev/null 2>&1 || needs="Deno (deno.com)"
  command -v cargo >/dev/null 2>&1 || needs="${needs:+$needs and }Rust (rustup.rs)"
  if [ -n "$needs" ]; then
    stop "Installing a commit builds Brisa on this computer and needs $needs."
    return 1
  fi
  source="$state/source"
  if ! { [ -d "$source/.git" ] || git clone -q "$origin" "$source"; } ||
    ! git -C "$source" fetch -q --force --prune --tags origin '+refs/heads/*:refs/remotes/origin/*'; then
    stop "Cannot read $origin. Check the connection; for a private repository, run: gh auth login"
    return 1
  fi
  latest=$(git -C "$source" rev-parse --verify -q "$1^{commit}") ||
    { stop "No commit $1 in $origin. Push it first, then try again."; return 1; }
  if [ -z "$(git -C "$source" for-each-ref --count=1 --contains "$latest" refs/remotes/origin refs/tags)" ]; then
    stop "Commit $1 is on no branch or release of $origin, so it is not installed."
    return 1
  fi
  git -C "$source" checkout -qf --detach "$latest" || { stop "Could not check out $latest."; return 1; }
}

# One update at a time. A lock this old was left by a build that was killed.
lock() {
  mkdir -p "$state"
  find "$state/updating" -maxdepth 0 -mmin +60 -exec rmdir {} \; 2>/dev/null
  mkdir "$state/updating" 2>/dev/null || return 1
  trap 'rmdir "$state/updating"' EXIT
  trap 'exit 130' INT TERM
  exec >"$state/update.log" 2>&1
}

# Ends the log with why nothing was installed. Settings > Updates shows the "brisa:" line.
stop() {
  echo "brisa: $1"
  echo "$(date): update failed"
}

# Why this Mac cannot run git and the compiler, if it cannot. With the Xcode license not accepted,
# the command line tools still work.
mac_problem() {
  [ "$(uname -s)" = Darwin ] || return 0
  if ! xcode-select -p >/dev/null 2>&1; then
    echo "Install the Xcode command line tools: xcode-select --install"
  elif ! problem=$(xcrun clang --version 2>&1); then
    tools=/Library/Developer/CommandLineTools
    if DEVELOPER_DIR=$tools xcrun clang --version >/dev/null 2>&1; then
      return 0
    fi
    case "$problem" in
      *license*) echo "Accept the Xcode license: sudo xcodebuild -license accept" ;;
      *) echo "The Xcode tools do not run: $(echo "$problem" | head -n 1)" ;;
    esac
  fi
}

# Stable installs the files of a release. Canary builds master from its own clone, so no working
# copy of yours is ever touched.
update() {
  # Asked for by name, it runs with automatic updates off and retries what failed.
  [ $force = no ] && setting_is update.auto false && return
  origin=$(cat "$state/origin" 2>/dev/null) || return
  problem=$(mac_problem)
  if [ -n "$problem" ]; then
    lock && stop "$problem"
    return
  fi
  if [ "$(uname -s)" = Darwin ] && ! xcrun clang --version >/dev/null 2>&1; then
    export DEVELOPER_DIR=/Library/Developer/CommandLineTools
  fi
  # Canary is the tip of master, stable the highest version tag.
  channel=${BRISA_CHANNEL:-}
  if [ -z "$channel" ]; then
    channel=canary
    setting_is update.channel '"stable"' && channel=stable
  fi
  pattern=refs/heads/master
  [ $channel = stable ] && pattern='refs/tags/v*'
  if [ -n "${BRISA_TARGET:-}" ]; then
    # A commit hash (short or full): fetch it and build it here.
    channel=build
    lock && get_commit "$BRISA_TARGET" || return
    ref=$latest
  elif ! found=$(GIT_TERMINAL_PROMPT=0 git ls-remote --refs --sort=-v:refname "$origin" "$pattern" 2>&1); then
    # Offline is no news in the background.
    [ $force = yes ] && lock && echo "$found" &&
      stop "Cannot read $origin. Check the connection; for a private repository, run: gh auth login"
    return
  fi
  if [ $channel != build ]; then
    found=$(echo "$found" | grep 'refs/' | head -n 1)
    latest=$(echo "$found" | cut -f1)
    ref=$(echo "$found" | cut -f2)
  fi
  [ -n "$latest" ] || return
  # Not what is installed, nor what the running app was built from.
  [ $force = yes ] || [ "$latest" != "$(cat "$state/master" 2>/dev/null)" ] || return
  [ $force = yes ] || [ "$latest" != "${BRISA_COMMIT:-}" ] || return
  # A version that did not build is not retried on every launch.
  [ $force = yes ] || [ "$latest" != "$(cat "$state/failed" 2>/dev/null)" ] || return
  [ $channel = build ] || lock || return

  echo "$(date): updating to $ref ($latest)"
  if [ "$(uname -s)" = Darwin ]; then
    echo "Replacing $app"
    case "$app" in
      /Volumes/* | */AppTranslocation/*)
        stop "Move Brisa to the Applications folder and open it from there."
        return
        ;;
    esac
    mkdir -p "$(dirname "$app")"
    if [ ! -w "$(dirname "$app")" ]; then
      stop "No permission to write to $(dirname "$app"). Move Brisa to ~/Applications."
      return
    fi
  fi
  cp "$0" "$state/launcher"
  if [ $channel = build ]; then
    unset BRISA_CANARY
    installer=$build
  elif [ $channel = stable ]; then
    rm -rf "$state/release"
    mkdir -p "$state/release"
    # The release appears a while after its tag. Until then, try again next time.
    if ! { download "${ref#refs/tags/}" "$package" "$state/release" &&
      tar -xzf "$state/release/$package" -C "$state/release"; }; then
      stop "Could not download ${ref#refs/tags/}. For a private repository, install gh and run: gh auth login"
      return
    fi
    source="$state/release"
    installer=install.sh
  else
    # Canary: use the build CI made of this commit, if it is ready. Else build here.
    source="$state/release"
    rm -rf "$source"
    mkdir -p "$source"
    if download canary canary-commit.txt "$source" && [ "$(tr -d '[:space:]' <"$source/canary-commit.txt")" = "$latest" ] &&
      download canary "$package" "$source" && tar -xzf "$source/$package" -C "$source"; then
      installer=install.sh
      export BRISA_CANARY=1
    else
      unset BRISA_CANARY
      needs=
      command -v deno >/dev/null 2>&1 || needs="Deno (deno.com)"
      command -v cargo >/dev/null 2>&1 || needs="${needs:+$needs and }Rust (rustup.rs)"
      if [ -n "$needs" ]; then
        stop "Canary builds Brisa on this computer and needs $needs. Install it, or choose the Stable channel."
        return
      fi
      source="$state/source"
      installer=$build
      if ! { { [ -d "$source/.git" ] || git clone -q "$origin" "$source"; } &&
        git -C "$source" fetch -q origin "$ref" &&
        git -C "$source" checkout -qf --detach FETCH_HEAD; }; then
        stop "Could not get the source of Brisa."
        return
      fi
    fi
  fi
  # Versions from before updating in place only know ~/Applications.
  if [ "$(uname -s)" = Darwin ] && [ "$app" != "$HOME/Applications/Brisa.app" ] &&
    ! grep -q BRISA_APP "$source/$installer"; then
    stop "${ref##*/} is too old to replace $app."
    return
  fi
  if (cd "$source" && sh "$installer"); then
    # Keep this launcher if the version just installed has an older one.
    grep -q BRISA_APP "$HOME/.local/bin/brisa" || cp "$state/launcher" "$HOME/.local/bin/brisa"
    [ $channel = build ] || echo "$latest" >"$state/master"
    echo "$(date): updated"
  else
    echo "$latest" >"$state/failed"
    stop "The installation of ${ref##*/} failed. See the log."
  fi
}

for arg in "$@"; do
  case "$arg" in
    --no-update) check=no ;;
    --update-now) update; exit ;; # what the background check runs
    --force-update) force=yes; update; exit ;; # Settings > Updates > Update now
    --install) install=yes ;;
    --temp) folder=--temp ;;
    *) [ "${install:-}" = yes ] && { BRISA_TARGET=$arg; export BRISA_TARGET; force=yes; update; exit; }
      folder=$(cd "$arg" && pwd) || exit 1 ;;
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
