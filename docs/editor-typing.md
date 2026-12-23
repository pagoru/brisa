# Typing speed

What runs per key press, and how it is kept small. Issue 0066.

## Rules

- A completion request reads one line, not the whole text, until it has to send the file: class names only read the text inside a string, import quotes read the line, package search reads the last 200 characters.
- JSDoc widgets (`editor/jsdoc.ts`) read the whole text again only when an edit touches a comment mark (`/` or `*`), a block, or the line under one. Other edits and cursor moves reuse the blocks found before.
- The project index (`index` request, all programs and checkers built) runs in the editor's type service and cannot be interrupted, so the scan asks for it only after 20 seconds without typing. Before, it ran right after the scan and held up completion for as long as one program took to build (about 0.5 s with 300 files, seconds in big projects).
- Background checks already wait for a pause in typing (`typing.ts`).

## Measuring

Turn on `debug.typingTiming` (Settings, Debug) and restart Brisa. `.brisa/typing-timing.txt` in the project then holds the time from key press to the second frame (p50, p95, max), the window's long tasks, and how often each command was sent to the app. Combine it with `debug.stallLog` for what froze a frame.

## Git-only changes (issue 0069)

The file watcher emits `git-changed` (not `fs-changed`) when a burst touched only `.git`, and the auto fetch tells views the same way (`changed(root, true)`). The type service ignores such `brisa:fs` events, so a fetch never starts a project scan. A scan with nothing stale shows no "Checking problems" task.

## Scan after a rest (issue 0070)

A file change (a save) no longer starts the project scan 2 s after the type service refreshes. The scan waits `problems.scanDelay` seconds (default 90, 0 = only when the project opens); the next refresh cancels a waiting scan and starts the wait again, so nothing runs while files are saved every minute. Open editors still check as you type.

## Checks stop for a key (issue 0072)

The type service is one thread. A check of the open file (`diagnostics`, `colors`, `deprecated`) takes 0.3 s on a 450-line file and seconds on a big one, and it used to run to the end while the next key's completion waited behind it (measured: completion 262 ms during a check, 50 ms idle). Checks start after a pause, so the first key after a pause always met one.

Now `types/stdin.ts` (a worker) reads the requests and raises a flag in shared memory when an editing request arrives. A running check watches it (TypeScript's cancellation token, plus `check()` in the loops of `colors.ts` and `deprecated.ts`), stops, and goes back in the queue behind the editing requests (`interrupt.ts`). The queue keeps one pending check per method and file; the older asks are answered with the newer result (`also`). Completion during a check now costs about the same as when idle (about 60 ms).

## Opening a file (issue 0072)

Opening a file adds it to the program, and TypeScript then resolved every import of every file again with no cache: about 1 s of `stat` calls, so each new file cost 300 to 600 ms before its first answer. The service now keeps a module resolution cache per set of options (`resolutions` in `types/main.ts`, forgotten by `refresh`), and versions of files under `node_modules`, `.brisa/types` and TypeScript's `lib` are not read from disk again until a refresh. Measured on this repo: first answer for a new file 300-600 ms before, about 50 ms after.

## Versions of open files (issue 0118)

TypeScript reads a file again only when its version changes. `types/overlays.ts` counts versions once for all open files and never starts again, so a file closed and opened with other text gets a new one. Before, it got version 1 again, and colors and warnings landed at the positions of the old text.
