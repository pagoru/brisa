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
