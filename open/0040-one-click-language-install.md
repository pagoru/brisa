---
id: "0040"
type: feature
status: in-progress
priority: p2
area: settings
summary: One-click install of the programs each language needs, from Settings > Languages
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Settings > Languages only shows install commands to copy. Add a button per missing program and an "Install all" button that downloads what Brisa can into its own cache (no system package managers), with progress in background tasks. Say plainly which programs cannot be installed this way.

## Steps to reproduce

n/a

## Expected

- Each missing program that Brisa can fetch has **Install**; each language and the page have **Install all**.
- Downloads go to `~/.cache/brisa` (Windows: `%LOCALAPPDATA%\BrisaCommand`) and are found without touching the `PATH`.
- Progress and failures show in the background task list.
- Programs that need a system installer (rustup, PHP) say so and keep their command or link.
- Docs describe the pattern so new languages follow it.

## Actual

Only a copyable command or link is shown.

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Install button per program and Install all per language and globally.
- [ ] Installs: Deno, Node, rust-analyzer, Intelephense.
- [ ] Clear message for programs that cannot be installed.
- [ ] docs/language-install.md explains how a new language joins.

## Notes

Language templates for new projects are a separate thread. Lua (0039) should follow the new pattern once both merge.
