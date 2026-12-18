---
id: "0024"
type: bug
status: done
priority: p2
area: other
summary: Selecting an open folder in the tree collapses it; only the chevron should toggle
assignee: ""
resolution: "Fixed in PR 275"
created: 2026-12-18
---

## Description

Clicking a folder row in the project tree toggles it, so selecting an already open folder closes it.

## Steps to reproduce

1. Open a folder in the project tree.
2. Click the folder name.

## Expected

An open folder stays open when selected. Only the chevron collapses or expands it.

## Actual

The folder collapses.

## Environment

- Brisa version / commit: master 386baa2
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Clicking an open folder row keeps it open.
- [x] Clicking a closed folder row opens it.
- [x] Clicking the chevron toggles it.

## Notes

Fix in app/client/cards/FilesCard.tsx.
