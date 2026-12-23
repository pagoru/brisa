---
id: "0141"
type: bug
status: done
priority: p2
area: editor
summary: Closing the last file shows an empty Editor tab though its group has other cards
assignee: "claude"
resolution: "PR #375"
created: 2026-12-23
---

## Description

When the last open file closes and its group has other cards, an empty Editor tab appears, in that group, in another one or in a new one. It should only stand in for a file when the group would be left empty.

## Steps to reproduce

1. Open a file, and a card such as Problems as a tab beside it.
2. Close the file.

## Expected

The Editor tab does not appear and the other card comes to the front. The next file opens in that same group.

## Actual

An empty Editor card appears. The header also keeps the name of the closed file.

## Environment

- Brisa version / commit: 45292f0
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Closing the last file in a group with other cards adds no Editor tab.
- [x] With another group of files in sight, a group that held only the file closes, and the other cards keep their size.
- [x] The last group of files, when it held only the file, shows the empty Editor in its place, also when the file is deleted.
- [x] The next file opens where the last one closed, also after a view switch or a restart.
- [x] Docs updated.

## Notes

n/a
