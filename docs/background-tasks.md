# Background tasks

Toasts at the bottom right show what runs in the background. Turn them off in Settings > Appearance > "Background task toasts" (`appearance.backgroundTasks`).

## Behavior

- A task shows after 400 ms, so quick jobs never flicker. Finished tasks stay for 1.5 s.
- A failed task stays until dismissed, with its message, Retry (when the job can run again) and Dismiss.
- At most 3 toasts show. The rest collapse into "+N more". Failed tasks come first.
- Click a toast or "+N more" for the **Background tasks** list: running, failed and the last 30 finished tasks. Escape or a click outside closes it. "Clear failed" dismisses all failures.
- Determinate tasks show a bar and "X of N". The others show a spinner.
- Running tasks with a Cancel action show a stop button.
- Position: fixed, 44 px above the window's bottom edge, so it sits above the Project card's status bar and the editor's badge.

## Typing

Redraws are gathered: one per 120 ms, one per second while a key is pressed (see [typing.md](typing.md)). Updates only change the registry, so no layout work happens between redraws.

## Reporting a task

`app/client/background.ts` is the registry.

```ts
const task = startTask("Label", { detail, key, retry, cancel });
task.update({ detail, done, total });
task.done(); // or task.fail(error)

await track("Label", (task) => job(task), options); // done/fail from the promise
```

A `key` replaces a running task with the same key.

## Wired in

| Job | Label |
| --- | --- |
| Problems scan (progress by file, cancellable) | Checking problems |
| Deno, Node, TypeScript, Prettier downloads | Preparing toolchain |
| Git fetch, pull, push | Fetching, Pulling, Pushing |
| Clone from GitHub | Cloning |
| Workflow runs (cancel = stop) | Workflow running |
| Update check | Checking for updates |
| Settings sync | Syncing settings |

Not wired yet: Prettier runs, find in project, preview start, brisa auto-update install, cache loads.
