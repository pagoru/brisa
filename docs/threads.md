# Where work runs

The window (webview main thread) only draws and handles input. Everything slow runs elsewhere.

| Work | Where |
| --- | --- |
| Drawing, editor keystrokes, React | Webview main thread (one thread) |
| Commands (git, files, search, tasks list, Prettier, downloads) | Rust core, async runtime of 16 threads plus a blocking pool |
| Type service (completion, hover, checks) | Child Deno process, one per project |
| [PHP array keys](php-arrays.md) | Rust indexes names on disk. A Web Worker parses PHP and infers types |
| Problems scan | Second Deno process, low CPU and disk priority |
| Terminals, workflow runs, [tasks](running-tasks.md) | Shell in a pty child process, one per terminal or task |
| [System usage](system-usage.md) | Rust, blocking pool, only when the window asks |
| Preview browser | Child Chrome process |
| Writes to a service or a shell | A writer thread each, fed by a queue |

## Background tasks (rail list)

The list is only a registry in the webview (`background.ts`). Each entry reports a job that runs somewhere above: a git call or download in the Rust runtime, a scan in the low-priority Deno process, a workflow in a terminal process. The webview only awaits their answers, so no task runs on the UI thread. Updates are batched (see [typing.md](typing.md)).

## Rules

- A command that starts a process or waits on the disk is never a plain `#[tauri::command] fn`: those run on the main thread. Use `async` plus `spawn_blocking`, or `#[tauri::command(async)]`.
- Anything sent to a child process goes through its writer queue, never a direct write: a busy child with a full pipe would freeze the window.
- What a child process prints goes to the window one piece at a time, the next after the window asks (see [terminal-output.md](terminal-output.md)).
- Keep order where it matters (terminal input, service requests): queue, do not spawn a task per message.

## Finding a freeze

Settings > Debug > "Log window freezes" (restart Brisa) writes every frame over 200 ms to `.brisa/stalls.txt` in the project, with the core commands and `brisa:` events of the second before it (`app/client/stall.ts`).

## Priority of what you run

Terminals start their shell at nice 6, which every command in it inherits, so a Deno task or a build that uses every core at its start cannot starve the window. File-change bursts wait until they are over (400 ms quiet, at most 3 s) before the views refresh.
