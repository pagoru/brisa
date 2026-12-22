# Typing comes first

While you type, the editor, completion and type info are the only work that runs. Everything else waits.
Setting: `editor.pauseWhileTyping` (Settings > Background tasks, default on).

## The signal

`app/client/typing.ts` watches key presses and text input. Typing is on from the first key until 700 ms after the last one. Jobs use:

- `isTyping()` to check, `whenIdle()` to wait for a pause.
- `whenQuiet(key, fn)` to run now, or once after the pause. Calls with the same key collapse into the last one.
- What waited then runs one job at a time, with a frame between two. A key press keeps the rest for the next pause.
- `onTyping(listener)` for views that follow the signal (the preview stream).

## What waits

- Project-wide problem scan: no new file starts while typing, nor within 1.5 s of an editor check.
- Type check, deprecated strikethrough, type colors: wait for a pause. Syntax errors show first, as they are cheap.
- File watcher refresh (`brisa:fs`: tree, git status, toolchain, tasks, type service rescan): coalesced until the pause.
- Saving the problems cache to disk (see [problems-cache.md](problems-cache.md)).
- Auto fetch, settings sync push, preview auto-reload, preview storage save, terminal job polling.
- Terminal output: shown at a slower pace while you type elsewhere (see [terminal-output.md](terminal-output.md)).
- Preview screencast: follows the same signal (and its own setting, `preview.pauseWhileTyping`).

User actions (Find, save, format, running a task) are never delayed.

## The type service

One process per project handles one request at a time (`app/core/types/queue.ts`):

1. Completion, completion docs, hover, go to definition, syntax errors first.
2. Type check, colors, deprecated for the open file, class names (see [class-names.md](class-names.md)).
3. Usages and rename.
4. Scan, refresh, sources last, and only 800 ms after the last editing request.

A newer completion or hover for the same file drops the older one (answer `cancelled`).
A request already running cannot be stopped: TypeScript runs synchronously in that process.

## Measuring

- Settings > Debug > Typing performance shows p50 and p95 round trips of the last 200 requests per kind. Slow ones (over 150 ms) are logged with `console.debug`.
- `scripts/bench-typing.ts` types into a large file while a scan is queued. See its header for before/after use.

## Lighter background work

- The project scan runs at most every 45 s after file changes, waits 3 s after the last editor check, and rests 120 ms between files.
- `index` builds one program per turn and goes back in the queue, so a completion never waits for the whole project.
- Two service processes per project: one at normal priority answers the editor (completion, hover, diagnostics, usages, index); the other, at low CPU and disk priority, checks the other files (`sources`, `stamps`, `problems`). A long check there can never block Ctrl+Space. `refresh` goes to both.
- Sends to a service are queued for a writer thread in the core, so a busy service never freezes the window (see [threads.md](threads.md)).
- File versions are cached 1.5 s in the service, so each call no longer stats every file of the program. A completion spends at most 40 ms on row types.
