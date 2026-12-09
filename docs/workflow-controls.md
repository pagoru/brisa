# Rerun and stop workflow runs

A run keeps its terminal card. Rerun types the command into the same shell, so the run stays in its place in the card. The result it replaces moves into the [history](#history).

## Where

| Place | Actions |
| --- | --- |
| Run card, top bar | **Stop** while running; **Rerun** and **Rerun failed** when it ends |
| Bottom left list | Icon on each row: ■ Stop while running, ↻ Rerun when done; **⋯** or right-click for the rest |
| Workflow file in the tree, and its editor tab | **Run Workflow**, **Rerun Workflow**, **Stop Workflow** |

The row menu adds **Show Terminal**, **Rerun Failed Jobs**, **Copy Command** and **Clear Result**.

## States

- Running: Stop is on, Rerun is off.
- Finished: Rerun is on, Stop is off.
- Closing the card keeps the run, its result and its icon. A run still going ends as **Stopped**. Rerun is off then; **Run again** or Run Workflow starts a new card.
- **Rerun Failed Jobs** is on after a failure. It runs `act -j <job>` for each failed job, so the card then lists only those jobs.
- **Clear Result** removes the run from the list and history. An open card stays and can run again.

Status marks and the lists follow the same run state, so they change at once.

## History

Open a workflow file: its editor shares the card with **Runs** at the right (drag the corner to resize). Each row has the status icon, start time, result, jobs, duration, and Stop, Run again and ✕ (remove). Click a row to see its jobs, steps and logs below; **Show Terminal** is there while the card is open.

- Kept per project in `.brisa/workflow-runs.json` (not committed), the last 20 runs of each workflow, logs cut to the last 200 lines per step. Restored when the project opens, so icons survive restarts. A run that was going when Brisa quit shows as Stopped.
- The file's icon and the bottom left status follow each workflow's latest run. Older runs only count in the history.
- Writes are throttled and wait for a pause in typing ([typing.md](typing.md)).

Problems found in files are cached the same way, in `.brisa/problems.json`: [problems.md](problems.md).

## Stop

Stop sends Ctrl+C to the terminal. `act` stops its containers, then the run shows **Stopped** (red ✗). While waiting it shows **Stopping…**.

If the run is still going after 8 seconds, Ctrl+C is sent once more. After 8 more seconds a message says it did not stop; closing the card ends the shell, and Docker may need a manual check for leftover containers.

## Limits

- Rerun needs the shell in the card to be alive.
- On Windows there is no steps view or pass mark, so Rerun Failed Jobs is not offered there.
