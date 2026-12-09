# Run GitHub workflows

Right-click a file in `.github/workflows` (`.yml` or `.yaml`), in the Project card or on its editor tab, and pick **Run Workflow**. It runs on this computer in a new terminal card, with [`act`](https://github.com/nektos/act) and Docker.

## Steps

Once a job starts, the card shows the run the way GitHub does:

- Each job with its steps: ○ queued, spinner running, ✓ passed, ✗ failed, ⊘ skipped, and how long each took.
- Click a step to see its log. The running step and failed ones open by themselves.
- **Terminal** shows the full output, **Steps** goes back, **Stop** sends Ctrl+C.

The list is read from the saved file and filled in from `act --json`. The terminal prints those lines as text. Anything before the first job, such as `act`'s questions or errors, stays in the terminal.

## Status

The terminal's tab shows how the run goes:

| Mark | Meaning |
| --- | --- |
| Spinner | Running |
| Green ✓ | Passed |
| Yellow ✓ | Passed, but some jobs were skipped |
| Red ✗ | Failed or stopped (Ctrl+C) |

## Status in the Project card

The bottom left of the Project card shows all runs of this session together: a spinner while any runs, red ✗ when one failed (with "N of M failed"), yellow ✓ when jobs were skipped, otherwise green ✓, plus the number of workflows. Click it for a list; click a run to show its terminal. With no runs it says "No workflow runs".

Only runs started here are counted. GitHub's own runs are not read yet.

## Status in the file tree

A workflow file in the Project card shows how its latest run here went, in place of its usual icon: gray circle if it has not run, green ✓ passed, yellow ✓ passed with jobs skipped, red ✗ failed or stopped, a spinner while running. Hover for the result and the time. It follows the same runs as the bottom left status.

## Requirements

- `act`: `brew install act` on macOS. On Linux see [installation](https://nektosact.com/installation/).
- Docker, running: Docker Desktop, OrbStack or the Docker service. Podman is [not supported by `act`](https://nektosact.com/installation/).

If `act` is missing, the terminal shows the install command for this computer and asks before running it; on Linux, `sudo` then asks for your password. If Docker is missing, stopped or not allowed for your user, it says how to fix it. On its first run `act` asks which container image to use; answer in the terminal.

## Limits

- The workflow runs as saved on disk, with the event `act` picks from it (`push` when it has one).
- No secrets or GitHub token are passed, so steps that need them fail.
- Jobs for macOS or Windows runners are skipped.
- On Windows `act` runs the same way, without the steps view or the pass or fail mark.

Rerun, stop and more: [workflow-controls.md](workflow-controls.md).

Background runs and a tests card are still [planned](plan/background-tests.md).
