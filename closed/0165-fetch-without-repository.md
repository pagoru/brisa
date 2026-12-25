---
id: "0165"
type: bug
status: done
priority: p2
area: git
summary: The automatic fetch fails again and again in a project that is not a Git repository
assignee: "Claude"
resolution: "PR #397"
created: 2026-12-25
---

## Description

A project whose folder is in no Git repository shows "Fetching: fatal: not a git repository (or any of the parent directories)" in Background Tasks, many times. The automatic fetch runs there on opening and every 5 minutes, and each failure is a new entry.

## Steps to reproduce

1. Open a folder that is in no Git repository, with the Git plugin on.
2. Open Background Tasks.

## Expected

Nothing is fetched and nothing is reported. A repository whose fetch keeps failing is listed once.

## Actual

A failed "Fetching" task on opening and after every automatic fetch, and the rail button turns red each time.

## Environment

- Brisa version / commit: 8e6412b
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The automatic fetch skips a folder without a repository. The Fetch button still says what git answers.
- [x] A repository that git cannot read is still reported.
- [x] A background job that fails again replaces its earlier failure in the list.
- [x] Docs updated.

## Notes

Related: 0070 (quiet tasks), 0050.
