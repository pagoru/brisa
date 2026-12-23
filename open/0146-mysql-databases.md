---
id: "0146"
type: feature
status: in-progress
priority: p1
area: other
summary: MySQL databases in the Database panel with their tables drawn, migrations in SQL, queries, backups, server and settings
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

MySQL works today as a plain connector (docs/database.md). Make it work the way Deno KRV databases do in the panel (0142, docs/database-krv.md). Wanted by the user. Mock: https://claude.ai/artifact/KS7CVoH7QTHKj655L56EVn

## Steps to reproduce

n/a

## Expected

- The same tabs as Deno KRV (Tables, Data, Migrations, Backups, Test, Settings), plus Server, with a setup for a connection that is new here.
- Each connection is Local, Staging or Production. Production starts read only and asks for the database's name.
- The diagram is read from the server. Changes are a draft until Apply, which writes a migration in plain SQL and backs up first.
- MySQL cannot take back a change of tables, so a migration that stops halfway keeps the step and goes on from there.
- Rows can be filtered, changed, added and deleted. Queries are `.sql` files of the project.
- Today's connections, passwords, SSH tunnels and saved queries keep working.

## Actual

n/a

## Environment

- Brisa version / commit: 57ab6d7
- OS and version: all
- Deno / Node versions: none needed

## Acceptance criteria

- [ ] Looking at a database never changes it.
- [ ] Read only is kept by the server's session, not only by the interface.
- [ ] Tests against a real MySQL and MariaDB.
- [ ] Docs updated.

## Notes

Related: 0142, 0144.
