---
id: "0139"
type: bug
status: in-progress
priority: p1
area: other
summary: The start with many tabs, big folders, Find in Files and the git log are slow
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

A project comes back with all its tabs, and each one built its editor before the window was ready. Big folders and Find in Files drew every row at once, and a click in the git log drew all its rows again.

## Steps to reproduce

1. Open a project with 18 tabs and start Brisa again.
2. Open a folder with 1,500 files.
3. Search `const` in Find in Files, and click commits in the log.

## Expected

The project is on screen in about a second, and lists show their first rows at once.

## Actual

2.9 s for the start, 0.5 s for the folder and for the search results.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux (WebKitGTK), sandbox without a GPU
- Deno / Node versions: Deno 2.9.6

## Acceptance criteria

- [ ] Editors behind another tab do not hold up the start, and unsaved text is not affected.
- [ ] Long lists show their first rows without drawing all of them.
- [ ] Docs updated, with times before and after.

## Notes

Related: 0083, 0084, 0085. See docs/interface-speed.md on master.
