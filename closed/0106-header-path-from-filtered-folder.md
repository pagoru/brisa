---
id: "0106"
type: feature
status: done
priority: p2
area: other
summary: With a folder filter on, the header shows the open file's path from the filtered folder
assignee: "agent"
resolution: "PR #349"
created: 2026-12-22
---

## Description

A folder filter limits the Project panel, the searches and the tasks to one folder, but the window header still shows the open file's whole path from the project. In a deep folder that repeats the part everyone already knows.

## Steps to reproduce

n/a

## Expected

With `apps/web/src/checkout` filtered, `apps/web/src/checkout/steps/Address.tsx` shows as `checkout/steps/Address.tsx`. A file outside the folder keeps its path from the project, and hovering still gives the full path. It follows the filter at once, wherever the filter was set.

## Actual

n/a

## Environment

- Brisa version / commit: 94fcf3f
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The header path behaves as in Expected.
- [x] Docs updated.

## Notes

- Related: 0079 (header path), 0105 (only the filtered folder).
