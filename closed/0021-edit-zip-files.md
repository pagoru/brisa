---
id: "0021"
type: feature
status: done
priority: p2
area: editor
summary: Edit files inside a zip in the editor, save to recreate it, and detect zips by content
assignee: "claude"
resolution: "PR #273"
created: 2026-12-18
---

## Description

Zips (and .jar, .docx, .apk and so on) open read-only in the archive card. Wanted: edit text files inside a zip directly, with a top-right Save button that recreates the zip. Zips must also be detected by their first bytes, so a file with another extension, or none, opens as a zip.

## Steps to reproduce

n/a

## Expected

- Text files in a zip are editable in the archive card.
- A Save button at the top right (and Cmd/Ctrl+S) rewrites the zip with the edits.
- A file starting with `PK` opens as a zip whatever its name.

## Actual

n/a

## Environment

- Brisa version / commit: master 9856acb
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Edit and save a text file in a zip; other entries are unchanged.
- [ ] Extensionless and renamed zips open in the archive card.
- [ ] Tests for the rewrite and the detection.
- [ ] Docs updated (docs/archives.md).

## Notes

Tar archives stay read-only.
