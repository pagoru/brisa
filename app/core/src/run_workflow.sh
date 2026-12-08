# Runs one GitHub workflow with act. The marks tell Brisa how it went, and are not shown.
mark() { printf '\033]7770;%s\007' "$1"; }
fail() {
  printf '\n%s\n' "$@"
  mark fail
  exit 1
}

mark running
command -v act >/dev/null 2>&1 || fail \
  "act is not installed. It runs GitHub workflows on this computer." \
  "  macOS:  brew install act" \
  "  Others: https://nektosact.com/installation/"
command -v docker >/dev/null 2>&1 || fail \
  "Docker is not installed. act runs each job in a container." \
  "  macOS: brew install --cask docker (or: brew install orbstack)" \
  "  Linux: https://docs.docker.com/engine/install/"
docker info >/dev/null 2>&1 || fail \
  "Docker is not running. Start Docker Desktop, OrbStack or the Docker service, then run again."

# Ctrl+C stops act, and the script stays to report it. Brisa turns the JSON lines back into text.
trap : INT
if act -W "$1" --json; then mark pass; else mark fail; fi
