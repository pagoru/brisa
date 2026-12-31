---
id: "0121"
type: feature
status: in-progress
priority: p1
area: editor
summary: Replace text in the whole project, with a preview of every change
assignee: "cout970"
resolution: ""
created: 2026-12-23
---

## Description

Find in Files searches the whole project but cannot replace. Changing a text in many files means opening them one by one, or using a terminal.

## Steps to reproduce

n/a

## Expected

- Find in Files gets a replace field, opened with its own action, **Replace in Files**, and key: WebStorm's Cmd/Ctrl+Shift+R, and a free one in the Eclipse keymap, where that key searches file names.
- Each match shows the line before and after. A file or a single match can be unticked, as in Rename Symbol.
- It works with what the search has now: match case, whole words, regular expressions and the folder limit. With a regular expression, `$1` puts a group in the new text.
- A file mask, such as `*.php`, limits both finding and replacing.

## Actual

n/a

## Acceptance criteria

- [ ] Replaces the ticked matches in every file, or nothing if one file cannot be written.
- [ ] Open editors change in place, also with unsaved text, and undo works in each.
- [ ] A file that changed since the search is not overwritten: it says so and searches again.
- [ ] When there are more matches than the list shows (1000 today), it says so before replacing.
- [ ] Line endings stay as they were. Binary, ignored and too large files are left alone, as in the search.
- [ ] Asks before replacing, with the number of matches and files.
- [ ] Tests, and `docs/search.md` and `docs/shortcuts.md` updated.

## Notes

- Code: `app/client/find/FindInFiles.tsx`, `app/core/src/search.rs`. `app/client/editor/rename.ts` already writes to many files, all or none, and to open editors.
- Regular expressions are Rust's in this search.
