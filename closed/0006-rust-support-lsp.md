---
id: "0006"
type: feature
status: done
priority: p2
area: editor
summary: Support Rust projects through rust-analyzer
assignee: "cout970"
resolution: "PR #268"
created: 2026-12-17
---

## Description

Rust is only highlighted (docs/editor.md). Add rust-analyzer (LSP) so Rust projects get problems, go to definition, usages, rename, hover and completion like TypeScript has.

## Steps to reproduce

n/a

## Expected

When a Cargo.toml is present and rust-analyzer is on PATH, Brisa starts it for the project and uses it for problems, Cmd+B, Option+F7, Shift+F6, hover and completion. Cargo tasks (build, test, run) show in the Tasks card.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Works on a sample Cargo workspace.
- [ ] No rust-analyzer: clear message, no errors.
- [ ] The server is stopped when the project closes.
- [ ] Generic LSP client reusable for other languages (see 0005).
- [ ] Docs updated.

## Notes

Brisa itself is partly Rust (app/core).

Pull request: #268. Close this when it merges.
