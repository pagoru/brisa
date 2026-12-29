---
id: "0192"
type: feature
status: in-progress
priority: p2
area: editor
summary: Python support with a language server, formatting, tasks and a New Project template.
assignee: "Claude"
resolution: ""
created: 2026-12-29
---

## Description

Python should work like the other languages of Brisa (Rust, PHP, Lua).

## Steps to reproduce

n/a

## Expected

`.py` and `.pyi` files get an icon, syntax colors and a language server. Projects run from the Tasks card and can be created from New Project.

## Actual

Only syntax colors.

## Environment

- Brisa version / commit: a664dc0
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Pyright or basedpyright gives problems, completion, hover, definitions, usages and rename, with the project's `.venv`.
- [ ] Settings > Languages and Plugins list Python; Pyright installs with one click.
- [ ] Ruff or Black formats.
- [ ] Tasks card runs Python projects; New Project has a Python template.
- [ ] Docs updated.

## Notes

PyPI package search is not part of this.
