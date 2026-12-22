---
id: "0112"
type: feature
status: done
priority: p2
area: editor
summary: Completion leaves out files and folders git ignores, with a setting to show them
assignee: "claude"
resolution: "PR #353"
created: 2026-12-22
---

## Description

Completion offers files and folders that git ignores, such as generated code and build output. Leave them out by default, and add a setting to show them.

"Ignored" means what git ignores, as in the Project card (docs/files.md). Outside git nothing is ignored. Installed packages stay, though `node_modules` is ignored.

## Steps to reproduce

n/a

## Expected

Rows that come from an ignored file or folder are not listed: paths inside import quotes, names that would be imported from the file, and class names of its stylesheets.

## Actual

n/a

## Environment

- Brisa version / commit: 273451d
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Import paths, auto-imports and class names leave ignored files out by default.
- [x] Tracked files in an ignored folder, installed packages and import aliases are still offered.
- [x] A setting on the Editor page shows them again.
- [x] Docs updated.

## Notes

n/a
