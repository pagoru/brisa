---
id: "0140"
type: bug
status: done
priority: p1
area: install
summary: macOS asks for Brisa's permissions again after every update
assignee: claude
resolution: "PR #374"
created: 2026-12-23
---

## Description

macOS ties permissions (folders, Full Disk Access, Accessibility, Screen Recording...) to the "designated requirement" of an app's signature. Brisa is signed ad hoc, so that requirement is the hash of one build, and each update is a new app to macOS.

## Steps to reproduce

1. On a Mac, give Brisa a permission in System Settings > Privacy & Security.
2. Update Brisa (any channel, or Install a commit) and restart it.

## Expected

The permission still works.

## Actual

macOS asks again, or the switch is on but does nothing.

## Environment

- Brisa version / commit: f1437c7
- OS and version: macOS
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Every way of installing (stable, canary, a commit, `deno task install-app`) gives the app the same designated requirement.
- [ ] A permission given to one build works in the next.
- [x] Docs updated.

## Notes

Apple on ad hoc signatures and permissions: https://developer.apple.com/forums/thread/795739
