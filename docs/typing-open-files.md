# Typing with many files open

Why a key could show up to a second late, and what keeps it from coming back. Issue 0085.

## Causes

- **Hover popups:** each key press and scroll sent an update to every open editor to close its hover popup, open or not. Now only an editor that shows one gets it (`editor/hoverGuard.ts`).
- **Change marks:** the gutter's marks were worked out again on every update, for every changed line. In a new or much-changed file that is every line. They are now kept and moved with the text (`editor/changes.ts`).
- **Problem marks:** the lane beside the scrollbar was drawn again whenever the caret changed line. Now only the caret's line moves (`editor/problemMarks.ts`).
- **git after each save:** every open tab asked git for its base text after each file change, several processes each, just as typing went on. [0083](file-speed.md) made them share one status; now a hidden tab also waits until it is shown (`plugins/brisa/editor/src/EditorCard.tsx`).

## Rules

- What runs on a key press must not depend on how many files are open.
- A gutter's or a plugin's `update` returns what it kept unless its input changed.
- A plugin's `update` never dispatches: CodeMirror throws and turns the plugin off. Use `EditorView.updateListener`.
- Work after a file change is for the tabs in sight. The others catch up when shown.

## Measured

The real app on Linux (debug build, Xvfb, no GPU), 15 files open, a 2,400-line file in front, 467 keys with pauses, auto save on. Key press to screen, p50 / p95 / max in ms:

| Run | Before (with 0083) | After |
| --- | --- | --- |
| 1 | 99 / 175 / 249 | 99 / 215 / 334 |
| 2 | 193 / 471 / 641 | 113 / 260 / 447 |
| 3 | 184 / 618 / 883 | 119 / 317 / 431 |

Runs differ a lot, and run 1 shows no gain. Before 0083 the worst key was 633 to 1,245 ms over four runs. An animated Web Preview beside the editor did not make typing slower. Drawing without a GPU is a large part of what is left. Not measured on macOS.

## Debug logs

`debug.typingTiming` and `debug.stallLog` follow commands through `onInvoke` in `app/client/invoke.ts`. Tauri's own `invoke` is read-only: replacing it threw, and the project window stayed blank. Import `invoke` from there, not from Tauri.
