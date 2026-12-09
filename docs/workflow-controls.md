# Rerun and stop workflow runs

A run keeps its terminal card. Rerun types the command into the same shell, so the run stays in its place in the lists and the card, with no new entry.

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
- Rerun is off once the run's card is closed. Run Workflow starts a new card.
- **Rerun Failed Jobs** is on after a failure. It runs `act -j <job>` for each failed job, so the card then lists only those jobs.
- **Clear Result** removes the run's mark and list entry. The card stays and can run again.

Status marks and the lists follow the same run state, so they change at once.

## Stop

Stop sends Ctrl+C to the terminal. `act` stops its containers, then the run shows **Stopped** (red ✗). While waiting it shows **Stopping…**.

If the run is still going after 8 seconds, Ctrl+C is sent once more. After 8 more seconds a message says it did not stop; closing the card ends the shell, and Docker may need a manual check for leftover containers.

## Limits

- Rerun needs the shell in the card to be alive.
- On Windows there is no steps view or pass mark, so Rerun Failed Jobs is not offered there.
