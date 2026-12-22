---
id: "0079"
type: feature
status: done
priority: p2
area: other
summary: The window header shows the open file's path from the project folder instead of its absolute path
assignee: "claude"
resolution: "PR #324"
created: 2026-12-22
---

## Description

The header shows the editor's file as `name [/home/me/code/app/src/name]`. The long absolute prefix is noise: the project is already named in the header. Show the path from the project folder. The hover card of an import has the same noise for files in Deno's npm cache.

## Steps to reproduce

n/a

## Expected

- A project file shows `src/name.ts`.
- A file outside the project shows `~/...`, or its full path when it is not in the home folder.
- Hovering the header path still shows the absolute path; Copy Path still copies it.
- The hover card names a file of Deno's npm cache by package: `@types/nodemailer/6.4.1/index.d.ts`.

## Actual

n/a

## Environment

- Brisa version / commit: 2762acb
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Header and hover card show the short forms above.
- [x] Tests cover both.
- [x] Docs updated.

## Notes

n/a
