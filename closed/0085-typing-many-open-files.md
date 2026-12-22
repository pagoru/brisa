---
id: "0085"
type: bug
status: done
priority: p1
area: editor
summary: Typed text shows up to a second late with many files open
assignee: ""
resolution: "Fixed in PR 334"
created: 2026-12-22
---

## Description

While typing, text sometimes shows about a second behind. Work per key press grew with the number of open files and changed lines, and each auto save made every open tab read its file and git diff again, just as typing went on.

## Steps to reproduce

1. Open about 15 files, with a long, much-changed one in front and auto save on.
2. Type with pauses of one to three seconds.

## Expected

Keys show at once, whatever is open.

## Actual

Some keys show 0.6 to 1.2 s late (real app on Linux without a GPU).

Found on the way:

- The first key in a TypeScript file logs "Calls to EditorView.update are not allowed while an update is in progress" and turns off the plugin that closes hover popups on edits.
- `debug.typingTiming` and `debug.stallLog` leave the project window blank.

## Environment

- Brisa version / commit: master 2762acb
- OS and version: reported on macOS, reproduced on Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] A key press does no work in the other open editors.
- [x] Hidden tabs do not read git after a save; they catch up when shown.
- [x] No plugin error on the first key; hover popups still close on edits.
- [x] Both debug settings work.
- [x] Docs updated.

## Notes

Related: 0066, 0077, 0083.
