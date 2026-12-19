---
id: "0040"
type: feature
status: done
priority: p2
area: other
summary: New Project offers a starter template per language (or Empty), temporary or not
assignee: "claude"
resolution: "PR #290"
created: 2026-12-19
---

## Description

Creating a project only offers a folder or a GitHub clone, and temporary projects are always Deno. Let the user choose a language (Deno, Node JS/TS, Rust, PHP, Lua once merged) or Empty. Each creates a hello world and the root config that runs it (deno.json tasks, package.json scripts, Cargo.toml, composer.json scripts).

## Steps to reproduce

n/a

## Expected

New Project > New: language list plus Empty, a Temporary toggle, folder and name otherwise. The project opens with the files and a runnable task.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Template picker in New Project, temporary or in a folder.
- [ ] Each template runs from the Tasks card.
- [ ] Docs updated (project-templates.md) and a rule to add a template with each new language.

## Notes

Lua (0039) has no run support yet, so it is not in the list.
