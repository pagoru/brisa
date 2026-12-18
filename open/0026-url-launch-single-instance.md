---
id: "0026"
type: bug
status: in-progress
priority: p1
area: install
summary: Opening a brisa://update link starts a new Brisa instance instead of using the running one.
assignee: claude
resolution: ""
created: 2026-12-18
---

## Description

Since launches on a folder skip the single-instance plugin (new windows, issue 0025), a Brisa started with `brisa <folder>` holds no instance lock. A `brisa://update?commit=<sha>` launch then finds no running instance and starts a second app.

## Steps to reproduce

1. Start Brisa with `brisa .`.
2. Open a `brisa://update?commit=<sha>` link.

## Expected

The running Brisa handles the link.

## Actual

A new Brisa starts.

## Environment

- Brisa version / commit: PR 276 branch
- OS and version: Linux, macOS
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A link and a plain launch reach the running app, whichever way it was started.
- [ ] New-window launches still open their own window.
- [ ] Docs updated.

## Notes

Related: 0025.
