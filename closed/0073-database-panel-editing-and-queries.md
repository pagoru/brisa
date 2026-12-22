---
id: "0073"
type: feature
status: done
priority: p2
area: other
summary: "Database panel: SQL completion, row editing, saved queries, sorting, live refresh and hidden schemas"
assignee: "cout970"
resolution: "PR #359"
created: 2026-12-20
---

## Description

Second step of the Database panel (0015), asked for by cout970 after trying it with MySQL 8.4. It needs the code of 0015, which is not on `master` yet.

## Steps to reproduce

n/a

## Expected

**Connections tree**
- System schemas (`mysql`, `sys`, `performance_schema`, `information_schema`) are hidden by default. Any schema can be hidden or shown, per connection.
- Queries are saved as files that Brisa keeps, not in the project. They are listed under their database in the tree and survive closing the card and the app.

**Query editor**
- Completion of table and column names, from the schema in use and the tables of the statement, aliases included.
- A green outline marks exactly what Ctrl/Cmd+Enter will run. Without a selection it is the whole statement at the cursor. With one, only the selected text: with `select * from clientes` selected in `select * from clientes where id > 50;`, the `where` is neither outlined nor run.

**Rows of a table or view**
- Columns are resized with the mouse. Title and values that do not fit end in an ellipsis.
- Next to the `WHERE` field, an `ORDER BY` field, for example `id desc`. Both have the SQL colors of the query editor.
- A button copies the query being shown, with its filter and order, to a query file to go on editing it.
- Rows can be edited. Changes stay pending and marked until one button sends them all, or another discards them.
- Optional auto refresh every second, to see live changes.

## Actual

All schemas are listed. The text of a query lives only in its card. The editor has no names to complete and does not show what it will run, although it already runs the selection or the statement at the cursor. Columns have a fixed maximum width, sorting is by clicking one header, and the grid is read only.

## Environment

- Brisa version / commit: 0015 merged with master db53f7a
- OS and version: Arch Linux, kernel 6.18.68
- Deno / Node versions: Deno 2.9.9

## Acceptance criteria

- [ ] The four system schemas are hidden in a new connection, and can be shown.
- [ ] A saved query is under its database after a restart, and can be renamed and deleted.
- [ ] Completion offers tables and the columns of aliased tables.
- [ ] The outline and what runs come from the same code (`db/sql.rs` splits statements today), with tests.
- [ ] Column widths change by dragging, with ellipsis in header and cells.
- [ ] `ORDER BY` and clicking a header stay in step.
- [ ] Edits are sent in one transaction, with values as parameters. They find rows by primary or unique key; without one, or in a view, editing is off and says why. A row changed meanwhile by someone else is reported, not overwritten.
- [ ] Auto refresh never overlaps requests, stops while the card is hidden or the connection is lost, and keeps the scroll and pending edits.
- [ ] Anything specific to MySQL stays behind `Driver`.
- [ ] Tests against MySQL; docs/database.md updated.

## Notes

Related: 0015, 0013 (SQL in strings). Can be done in several pull requests. Row editing was out of scope in 0015.

2026-12-20: started on top of the branch of PR #319 (0015), which has to merge first.
