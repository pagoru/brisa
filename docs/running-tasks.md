# Running tasks

A task (a `package.json` script, `deno.json` task, Composer script, Cargo command or Docker command) and its tab are separate things. The task runs until it ends or is stopped. The tab only shows its console.

## Where it shows

- **Tasks card:** a red square in place of the triangle, and a spinner. The square stops the task, a click on the row opens its console, and the arrow at the right (on hover) runs it again.
- **Its tab:** a bar with rerun, stop, the command, how it goes and for how long. A task of a sub-project has its folder in the title. Closing the tab leaves the task running.
- **[Background tasks](background-tasks.md):** running and ended tasks, with the same buttons. A click opens the console. The rail button counts the running ones.
- **Header:** the run button stops the selected task while it runs.

A task has one run at a time. Starting one that already runs shows its console.

## Stop

1. Stop presses Ctrl+C and waits, so the task can save and clean up. The square fades in and out meanwhile.
2. Stop again ends it at once: a hang-up to everything on its terminal, and a kill for what is still there after a second.

Rerun does the first step and starts the task in the same console once it has ended.

Closing the project or Brisa ends all of its tasks.

## When it ends

The console says `[finished]`, `[stopped]` or `[exited with 1]`, and is read-only. It keeps its output for as long as its tab is open or it is in the background tasks list. Clear takes it off the list.

## How it works

- `app/client/runs.ts` holds each run: its process, state and xterm. The card (`plugins/brisa/terminal/src/TaskConsole.tsx`) only borrows the xterm's element while it is open. `runState.ts` has the naming and how an exit code reads (with tests).
- `pty_spawn` with a `task` runs it through the login shell (`shell -l -i -c <task>`), so startup files and [pinned versions](toolchain.md) count as in a terminal. The shell ends with the task, and `pty_exit_code` tells how.
- A process left behind can hold on to the terminal, so a thread also watches the shell itself.
- To end a task, `terminal.rs` finds every process group on its terminal with `ps`.

Plain terminals and [workflow runs](workflows.md) are not tasks: they have a shell to type into, and end with their tab.

On Windows this is untested.
