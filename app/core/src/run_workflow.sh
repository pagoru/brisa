# Runs one GitHub workflow with act. The marks tell Brisa how it went, and are not shown.
mark() { printf '\033]7770;%s\007' "$1"; }
fail() {
  printf '\n'
  printf '%s\n' "$@"
  mark fail
  exit 1
}

mark running
trap 'mark fail; exit 130' INT
os=$(uname)

if ! command -v act >/dev/null 2>&1; then
  printf '\n%s\n' "act is not installed. It runs GitHub workflows on this computer."
  if [ "$os" = Darwin ]; then
    install="brew install act"
    command -v brew >/dev/null 2>&1 || fail "Install it: https://nektosact.com/installation/"
    printf '\n  %s\n' "$install"
  else
    # Without -b the script installs into ./bin, which is not on PATH.
    install="curl --proto '=https' --tlsv1.2 -sSf https://raw.githubusercontent.com/nektos/act/master/install.sh | sudo bash -s -- -b /usr/local/bin"
    printf '\n  %s\n' "$install"
    printf '%s\n' "" "On Fedora you can use the community package instead:" \
      "  sudo dnf copr enable goncalossilva/act && sudo dnf install act-cli" \
      "Docker must be running too."
  fi
  printf '\n%s' "Run the first command now? [y/N] "
  read -r answer || answer=
  case $answer in
    [yY] | [yY][eE][sS]) eval "$install" ;;
    *) fail "Nothing was installed." ;;
  esac
  command -v act >/dev/null 2>&1 || fail "act is still not installed. See the output above."
fi

command -v docker >/dev/null 2>&1 || {
  [ "$os" = Darwin ] && fail \
    "Docker is not installed. act runs each job in a container." \
    "  brew install --cask docker (or: brew install orbstack)"
  fail "Docker is not installed. act runs each job in a container." \
    "  https://docs.docker.com/engine/install/"
}
if ! error=$(docker info 2>&1 >/dev/null); then
  [ "$os" = Darwin ] && fail "Docker is not running. Start Docker Desktop or OrbStack, then run again."
  case $error in
    *"permission denied"*) fail \
      "Your user cannot reach Docker. Add it to the docker group (it grants root-level access):" \
      "  sudo usermod -aG docker \"\$USER\"" \
      "Then log out, log back in and run again." ;;
  esac
  fail "Docker is not running. Start it, then run again:" "  sudo systemctl enable --now docker"
fi

# Ctrl+C stops act, and the script stays to report it. Brisa turns the JSON lines back into text.
trap : INT
# Any more arguments are `-j job` pairs, to run only those jobs.
file=$1
shift
if act -W "$file" "$@" --json; then mark pass; else mark fail; fi
