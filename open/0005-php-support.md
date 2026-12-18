---
id: "0005"
type: feature
status: in-progress
priority: p3
area: editor
summary: Support PHP projects
assignee: "cout970"
resolution: ""
created: 2026-12-17
---

## Description

Open and work on PHP projects: highlighting, and ideally problems and go-to-definition through a language server.

## Steps to reproduce

n/a

## Expected

PHP files are highlighted (also PHP embedded in HTML). Optional: diagnostics and navigation via a PHP language server (e.g. Intelephense or phpactor) if installed. Composer projects are recognized.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] PHP highlighting with WebStorm-like colors.
- [ ] Missing language server degrades gracefully.
- [ ] docs/editor.md updated.

## Notes

Shares the language-server plumbing with 0006.

Pull request: #268. Close this when it merges.
