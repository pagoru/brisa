---
id: "0023"
type: feature
status: in-progress
priority: p2
area: editor
summary: Open a zip like a project, with the project tree, real editor tabs and file operations
assignee: "claude (PR #330)"
resolution: ""
created: 2026-12-18
---

## Description

Zips open in a basic archive card (issue 0021): a small tree, one editable text file at a time, and a Save button. Wanted: a zip that behaves like a project. Its files open in the normal editor, with the project tree, tabs, find in file and in project, syntax highlighting and language features as far as they apply, and changes saved back into the zip.

## Steps to reproduce

n/a

## Expected

- The zip's contents show in the project tree style (icons, context menu, folder filter).
- Files open as regular editor tabs, several at once, with the usual shortcuts. Save (Cmd/Ctrl+S) writes into the zip.
- Create, rename, delete, duplicate and move entries, and drag files in from the OS.
- Find in project searches inside the zip.
- Images and binary files open with the same viewers as in a project.
- A `.zip` file that fails to open shows the reason in the card.

## Actual

One text file at a time in the archive card; no adding, renaming or deleting entries.

## Environment

- Brisa version / commit: master b938609
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A zip opens with the project tree and editor tabs.
- [ ] Add, rename, delete and move entries, saved into the zip.
- [ ] Find in project covers the zip.
- [ ] Tests and docs (docs/archives.md) updated.

## Notes

Follows 0021. Unknown: how to hold a zip in memory without extracting (virtual file layer over the zip). Tar stays read-only unless asked.
