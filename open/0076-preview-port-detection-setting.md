---
id: "0076"
type: feature
status: in-progress
priority: p2
area: preview
summary: Setting in Settings > Preview to allow or disallow listening port detection
assignee: "Claude"
resolution: ""
created: 2026-12-22
---

## Description

A global option in Settings > Preview to turn listening port detection on or off. Until now only `preview.detect` in a project's brisa.json could, and it also turns off rendering.

## Steps to reproduce

n/a

## Expected

With the option off, ports are not read; addresses printed by terminals are still offered.

## Actual

n/a

## Environment

- Brisa version / commit: db53f7a
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] `preview.detectPorts` (default on) in Settings > Preview.
- [ ] Off: `pty_ports` is not called and found ports are removed.
- [ ] Docs updated.

## Notes

n/a
