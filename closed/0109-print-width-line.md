---
id: "0109"
type: feature
status: done
priority: p2
area: editor
summary: A vertical line in the editor at the page width limit of the project's Prettier config, after column 80 by default
assignee: "claude"
resolution: "PR #354"
created: 2026-12-22
---

## Description

Show a thin vertical line on the right side of the editor where a line gets longer than Prettier allows, so it is clear while typing what will wrap. It follows the `printWidth` that applies to the file. With no config that is 80, so the line is drawn right after column 80, where column 81 starts.

## Steps to reproduce

n/a

## Expected

- The line sits after column `printWidth`, for the same file and folder rules as Prettier: the closest config file, its `overrides`, `.editorconfig`, then the `prettier` options of `brisa.json`.
- Changing a config moves the line in open editors.

## Actual

n/a

## Environment

- Brisa version / commit: 273451d
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] With no config the line is right after column 80.
- [x] A `printWidth` in a Prettier config, an override, `.editorconfig` or `brisa.json` moves it, also in open editors.
- [x] It works when Prettier is not pinned, and never runs the project's config code.
- [x] A setting turns it off.
- [x] Docs updated.

## Notes

n/a
