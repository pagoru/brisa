---
id: "0124"
type: feature
status: open
priority: p3
area: git
summary: Show who last changed each line, and in which commit (git blame)
assignee: ""
resolution: ""
created: 2026-12-23
---

## Description

To know why a line is the way it is, its commit has to be searched in the history of the file. Git blame says it for each line. It is wanted now and then, so it must not take space all the time.

## Steps to reproduce

n/a

## Expected

- **Show Blame** in the menu of the editor tab and in Search actions adds a column beside the line numbers with the author and date of each line. The same action hides it.
- Pointing at it shows the commit: hash, message, author and date. A click opens it in the Log.
- Lines not committed yet are left blank.

## Actual

n/a

## Acceptance criteria

- [ ] Off by default, and turned on for one file at a time.
- [ ] Follows unsaved edits: what is typed moves the column and shows as not committed.
- [ ] Updates after a commit, a pull or a branch change.
- [ ] Opening it in a large file with a long history does not block the editor.
- [ ] Says so for a file git does not know, or a project without git.
- [ ] Tests, and `docs/git.md` updated. Its "Not yet" list is out of date: change markers, the merge view and searching the log by author exist.

## Notes

- `git blame --porcelain` gives the data. Code: `app/core/src/git/log.rs`, `app/client/editor/changes.ts` (a gutter that moves with the text and a popup on pointing, see 0117).
