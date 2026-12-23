---
id: "0145"
type: feature
status: done
priority: p2
area: other
summary: Plain Deno KV databases in the Database panel, with their entries, calls, backups, test and settings
assignee: "agent"
resolution: "PR #378"
created: 2026-12-23
---

## Description

Projects that use `Deno.openKv` without deno-krv have no schema, so the tables of 0142 do not fit them. The Database panel should open those databases as what they are: keys and values. It works as Deno KRV does, without the diagram and the migrations.

A mock was approved in the project thread.

## Steps to reproduce

n/a

## Expected

- The list has the databases that `Deno.openKv` of the project opens, the others in the project, new ones, any file and remote ones. A new one starts with its setup.
- **Entries**: by the parts of their keys, with a prefix and a filter. Values are written as TypeScript that is only read, never run. Fields of objects show as columns and change there.
- Entries such as `["users_by_email", email]` change with the one they lead to, in the same commit.
- **Code**: calls are files of the project, run on the database that shows.
- **Backups**, **Test**, **Settings**, Try on a Copy, Clear Database, Refresh and automatic refresh, as for Deno KRV.
- Settings > Databases turns it on. It starts off, and the panel offers it in a project that uses it.

## Actual

n/a

## Environment

- Brisa version / commit: e2a7fa9
- OS and version: all
- Deno / Node versions: Deno 2.6 or newer

## Acceptance criteria

- [ ] Looking at a database does not change it.
- [ ] Every kind of value comes back as it was: dates, bytes, maps, sets, bigints and counters.
- [ ] An entry that someone else changed is not overwritten, and its expiry is kept.
- [ ] The process has the network only while the project has a remote database.
- [ ] Docs updated.

## Notes

Follows 0142.
