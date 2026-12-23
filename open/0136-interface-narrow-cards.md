---
id: "0136"
type: bug
status: in-progress
priority: p2
area: other
summary: Problems, TODO, status bar, Preview, commit details, merge view and header are cut in narrow cards and windows
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

Several parts of the interface are cut when their card or the window is narrow.

## Steps to reproduce

1. Make the card 300 px wide (Problems, TODO, Log), or the window 640 px wide.

## Expected

See the acceptance criteria.

## Actual

- Problems: a long file name hides its count. TODO: the filter shrinks and This File is cut. The workflow status wraps in a one-line bar. Preview: the address does not fit. Commit details: the date line is cut in half. Merge view: a long branch is cut with no ellipsis. Header: one letter of the file name shows below 700 px.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux, WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Problems: the count is always in view.
- [ ] TODO: the filter has its own line.
- [ ] The workflow status stays on one line.
- [ ] Preview: localhost:3000 fits.
- [ ] Commit details: the date line is whole.
- [ ] Merge view: long names end in an ellipsis.
- [ ] Header: the file name hides when it does not fit.
- [ ] Docs updated.

## Notes

Before and after pictures: https://claude.ai/code/artifact/a16bef3b-9fec-4bec-954b-2d08337a6524
