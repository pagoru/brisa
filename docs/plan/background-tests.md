# Background tests and local CI

Decided (D13): tests run in the background **on demand**, configurable per project, and their status shows in the IDE. There is no fixed interval.

## Two sources

1. **Project tests:** `deno test`, or the `test` script in `package.json` (Vitest, Jest, etc.), run with the pinned toolchain.
2. **GitHub Actions workflows** from `.github/workflows/*.yml`, run locally.

## Running GitHub workflows locally

Possible with [`act`](https://github.com/nektos/act), an open source tool that reads the workflow files and runs each job in Docker containers that mimic GitHub's runners.

- Needs Docker (Docker Desktop or OrbStack on macOS, Docker on Linux).
- Not a perfect copy of GitHub: macOS and Windows runners cannot run locally, some actions expect GitHub services (caches, artifacts, OIDC), and secrets must be provided locally.
- The IDE would call `act` (installed or downloaded like the toolchain), pick the jobs to run, and parse the output.

So yes, they are "just Docker" for Linux jobs. Jobs that need macOS or Windows runners, or GitHub-only features, are skipped and marked as such.

## When they run

Nothing runs on its own unless the project config says so. Triggers are configurable:

- **Manual:** a Run tests button or shortcut on the Tests card (default).
- **On save:** optional, debounced.
- **On git events:** optional, for example after commit or branch switch.
- **Which suites:** choose per project what runs (all, or a subset).

Runs happen in the background so typing stays smooth, and a run is skipped if nothing changed since the last one.

## Status UI

- Status bar item: green/red/running, last run time.
- **Tests card**: list of suites and workflow jobs, failures with links to the file and line, full logs.
- Optional OS notification when a passing suite starts failing.

## Config

In `brisa.json`:

```jsonc
"background": {
  "tests": true,              // deno test / package.json test script
  "workflows": ["ci.yml"],    // GitHub workflows to run with act
  "triggers": ["manual"]      // "manual", "onSave", "onCommit"
}
```
