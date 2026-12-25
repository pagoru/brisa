# Background tasks

The **Background Tasks** button, at the bottom of the [rail](rail.md) unless [moved](rail.md#arrange), shows what runs in the background. On the welcome screen, and while the rail is hidden, toasts at the bottom right show it instead. Turn both off in Settings > Background tasks > "Show background tasks" or Settings > Right rail (`appearance.backgroundTasks`).

## Rail button

- The icon keeps the rail's color. A ring around the button tells the state, drawn as one SVG stroke so it is even on every side.
- **Running:** an accent arc sweeps over a faint track. It starts after 400 ms, so quick jobs never show. A green number counts the project's own [running tasks](running-tasks.md).
- **Done:** when the last running task ends, the arc closes into a full accent ring, then fades to idle (1.2 s).
- **Failed:** the ring closes in red and stays until the list is opened. While other tasks run, the track turns red under the sweep.
- Nothing pops up on its own. Click the button for the list; click it again, press Escape or click outside to close.

## List

- Header: "N running" and Clear, which removes finished and failed tasks.
- The project's [own tasks](running-tasks.md) come first in each part, with rerun and stop. A click on one opens its console. They stay until Clear.
- Running tasks first, then "Finished": failures first, then the last 30 finished tasks, newest first.
- Failed rows have Retry (when the job can run again) and Dismiss. Running rows with a Cancel action have a stop button.
- Determinate tasks show a bar and "X of N". The others show a spinner.

## Welcome screen toasts

A task shows after 400 ms, finished tasks stay 1.5 s, failed ones until dismissed. At most 3 show, failures first; the rest collapse into "+N more", which opens the same kind of list. In the rail list, finished and failed tasks clear themselves 5 minutes after they ended.

## Typing

Redraws are gathered: one per 120 ms, one per second while a key is pressed (see [typing.md](typing.md)). Updates only change the registry, so no layout work happens between redraws.

## Reporting a task

`app/client/background.ts` is the registry. `RailTasks.tsx` is the rail button and list, `BackgroundTasks.tsx` the welcome screen toasts.

```ts
const task = startTask("Label", { detail, key, retry, cancel });
task.update({ detail, done, total });
task.done(); // or task.fail(error)

await track("Label", (task) => job(task), options); // done/fail from the promise
```

A `key` replaces a running or failed task with the same key, so a job that keeps failing is listed once.

## Wired in

| Job | Label |
| --- | --- |
| Problems scan (progress by file, cancellable) | Checking problems |
| Deno, Node, TypeScript, Prettier downloads | Preparing toolchain |
| Prettier for projects that pin none | Downloading Prettier |
| Git fetch, pull, push | Fetching, Pulling, Pushing |
| Clone from GitHub | Cloning |
| Workflow runs (cancel = stop) | Workflow running |
| Update check | Checking for updates |
| App update install, also automatic, from `brisa` or another window | Updating Brisa, Installing <commit> |
| Settings sync | Syncing settings |

Not wired yet: Prettier runs, find in project, preview start, cache loads.

`quiet` tasks (automatic fetch, settings sync, problems check) show while they run and when they fail, but leave no "Finished" entry on success (issue 0070).
