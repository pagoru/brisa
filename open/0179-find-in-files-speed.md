---
id: "0179"
type: bug
status: in-progress
priority: p2
area: other
summary: Find in Files reads line by line on one core and lists the files with git on every key
assignee: "claude"
resolution: ""
created: 2026-12-25
---

## Description

`search()` in `app/core/src/search.rs` runs on one thread and matches each line. `find_in_files` runs `git ls-files` for each key.

## Steps to reproduce

1. Search for text in a project of 7,800 files.

## Expected

About 15 ms per search, and one file list until something changes.

## Actual

About 100 ms per search and 74 ms for the list (release build).

## Environment

- Brisa version / commit: acaea8f5
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The results are the same as with one thread.
- [ ] The list is made again after a file changes.
- [ ] Docs updated.

## Notes

n/a
