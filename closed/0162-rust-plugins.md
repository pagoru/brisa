---
id: "0162"
type: feature
status: done
priority: p1
area: other
summary: Plugins written in Rust run in Brisa as WebAssembly
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

Stage D of `docs/plugins/plan.md` (issue 0154): heavy work, or a whole panel, in Rust, closed in a sandbox.

## Steps to reproduce

n/a

## Expected

A plugin with a Rust crate is built at each save and runs, alone or beside its TypeScript half.

## Actual

n/a

## Environment

- Brisa version / commit: c17600d
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] A panel drawn from Rust, with buttons, fields and dialogs.
- [x] Jobs, limits, and a panic that stops only the plugin.
- [x] Both halves call each other.
- [ ] Tried on macOS and Windows.
- [x] Docs updated.

## Notes

Related: 0154, 0161.
