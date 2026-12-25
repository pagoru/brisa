---
id: "0177"
type: bug
status: done
priority: p1
area: other
summary: Files skipped while pasting cut files go to the Trash, and smaller errors
assignee: "Claude"
resolution: "PR #405"
created: 2026-12-25
---

## Description

Pasting files cut in another app trashes the originals of all of them, also of those answered with Skip, which were not copied. Smaller ones found with it are below.

## Steps to reproduce

1. Cut two files in the file manager.
2. Paste them in Project where one exists, and choose Skip.

## Expected

The skipped file stays where it was.

## Actual

It goes to the Trash, and its text is nowhere else than there.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Skipped files stay, also inside a folder.
- [x] Chat: an entry with an impossible date is refused.
- [x] HTTP: a request sent again can be cancelled.
- [x] Git: a renamed file does not hide that another one of the selection is gone; a merged file keeps the line endings of most of its lines.
- [x] Issues: a field that the file lacks is added.
- [x] S3: an error while emptying a bucket is told, a failed download leaves no empty file, long answers of the AWS CLI are read, a setting with a quote is refused.
- [x] Linux: opening a folder does not pass on the variables of the AppImage.
- [x] Docs updated.

## Notes

n/a
