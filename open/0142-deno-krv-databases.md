---
id: "0142"
type: feature
status: in-progress
priority: p1
area: other
summary: Deno KRV databases in the Database panel, with their tables drawn, migrations, calls, backups and settings
assignee: "agent"
resolution: ""
created: 2026-12-23
---

## Description

Projects that keep their data with `@da/deno-krv` (a library over Deno KV) have no way to see or change it in Brisa. The Database panel should open those databases next to MySQL's, with little friction: tables drawn with their relations, changed by dragging, and saved in the project so others get them with git.

A mock was approved in the project thread.

## Steps to reproduce

n/a

## Expected

- The list of the panel has the project's Deno KRV databases. Files, new ones and remote ones can be added.
- **Tables**: a diagram read from the project's `defineKRV`. Tables, fields, keys and relations are created and changed in it. Changes are a draft until **Apply**, which edits the file, writes a migration when rows have to change, backs up and runs it. All or nothing.
- **Rows** and **Code** below the diagram. A call is a file of the project that imports `db`.
- **Backups**, **Test** and **Settings** for each database. **Try on a Copy** touches neither the database nor the files.
- Settings > Databases turns each kind on and off.
- The list and the bottom panel open and close by themselves.

## Actual

n/a

## Environment

- Brisa version / commit: f4d0883
- OS and version: all
- Deno / Node versions: Deno 2

## Acceptance criteria

- [ ] Opens a database that an app made with deno-krv, without changing it.
- [ ] A change of the tables edits only what changed in the project's file, comments kept.
- [ ] A migration that fails leaves the files and the rows as they were.
- [ ] The project's code runs without access to the network or to files outside the project.
- [ ] Docs updated.

## Notes

Off by default. Changes made by hand in the tables file show in the diagram.
