---
id: "0144"
type: feature
status: in-progress
priority: p1
area: other
summary: SQLite databases in the Database panel, with their tables drawn, migrations in SQL, queries, backups and settings
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

Open and change SQLite files in the Database panel, the way Deno KRV databases work there (0142, docs/database-krv.md). Wanted by the user. Mock: https://claude.ai/artifact/BQ79Q1U2yUoqRLu3DDLV18

## Steps to reproduce

n/a

## Expected

- Settings > Databases turns SQLite on. The panel offers it in a project that has an SQLite file.
- The same tabs as Deno KRV: Tables, Data, Migrations, Backups, Test and Settings, with a setup for a database that is new here.
- The diagram is read from the database. Tables, columns and relations change by drag and drop, as a draft until Apply.
- Apply writes a migration in plain SQL, backs up first and can be undone once. A failure leaves everything as it was.
- Rows can be filtered, changed, added and deleted. Queries are `.sql` files of the project.
- A file that is not of the project opens too, and its tables change without migrations.

## Actual

n/a

## Environment

- Brisa version / commit: e2a7fa9
- OS and version: all
- Deno / Node versions: none needed

## Acceptance criteria

- [ ] Looking at a database never changes it.
- [ ] SQL of the project cannot reach other files.
- [ ] Tests with real files.
- [ ] Docs updated.

## Notes

Remote databases, such as Turso, are not part of this.
