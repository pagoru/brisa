---
id: "0046"
type: bug
status: done
priority: p2
area: other
summary: A new project opens main.ts whatever its template; each template should declare its own entry file
assignee: "claude"
resolution: "PR #295"
created: 2026-12-19
---

## Description

After New Project, Brisa opens `main.ts` even for templates that are not TypeScript (Rust, PHP, Lua, Node.js). Each language template must declare its entry file and that one opens. Empty opens nothing.

## Steps to reproduce

1. New Project, pick Rust (or PHP, Lua, Node.js), keep Temporary, Create and Open.

## Expected

The template's entry file opens (`src/main.rs`, `index.php`, `main.lua`, `index.js`, `index.ts`, `main.ts` for Deno). Empty opens no file.

## Actual

Brisa tries to open `main.ts`, which does not exist.

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Template registry has an `entry` per template, used by the client.
- [ ] No other place assumes `main.ts` for new projects.
- [ ] docs/project-templates.md lists the entry file and requires it for new templates.

## Notes

Related: 0040.
