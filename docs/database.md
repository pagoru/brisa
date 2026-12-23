# Database

The Database card connects to databases and looks inside them. Open it from the [rail](rail.md) or Search actions. **Settings > Databases** has the kinds and turns each on: MySQL 8, which is below, [Deno KRV](database-krv.md), [Deno KV](database-kv.md) and [SQLite](database-sqlite.md).

## Connections

- **Add… > Connection…** asks for host, port, user, password, an optional database and the encryption. **Test** connects and closes again. Right-click a connection to edit, disconnect or remove it.
- Connections belong to a project and are kept on this computer, in `databases.json` next to `settings.json`. A repository cannot bring one along, and nothing connects until you ask for it.
- **Save it** chooses where the password goes: nowhere, the system's keychain or Brisa's encrypted file. See [secrets.md](secrets.md). One that is not saved is asked for when connecting.
- Encryption: **any certificate** hides the traffic but does not prove who answers; **check the certificate** does, with an optional authority file.

## SSH tunnel

Uses the system's `ssh`, so names of `~/.ssh/config`, the agent and `known_hosts` work as in a terminal. The tunnel opens and closes with the connection. An unknown host key is shown and asked about; a changed one is refused.

The server's own databases (`information_schema`, `mysql`, `performance_schema`, `sys`) are hidden: **hidden databases**, at the end of the list, shows them. Right-click a database to hide it or to always show it. Each connection remembers its own.

## Tables

Click a table to open it in a card:

- **Rows**: 200 at a time, in the order of the primary key. `WHERE` takes a condition and `ORDER BY` an order, as `id desc`; Enter applies both. Right-click a header to sort by it, up or down, or not at all. Long values are cut: click one to see it whole, up to 5 MB.
- **Structure**: columns, indexes and foreign keys.
- **Create Statement**.

Drag the edge of a header to resize its column; double-click it for automatic widths. **Auto refresh** reads the rows again every second, only while the card is in front, and turns off when a read fails. It never asks while a read is under way, and after a slow one it waits as long as that took. **To Query** adds what you see to the end of the last query, to go on from there. **Cancel** stops a slow read.

## Changing rows

Double-click a value or press Enter on it to change it, or right-click it for `NULL` or an empty text. Nothing is sent until **Save Changes**; **Discard** forgets it all. All changes go in one transaction: if one fails, none is saved. A row that someone else changed since you started is reported, not overwritten.

It takes a primary or unique key to find the row again. Views, binary and generated columns are only read.

[database-queries.md](database-queries.md) has the queries, and how to copy rows in other formats.

## Limits

- No adding or deleting rows in the grid.
- Changes that were not saved are lost if the card closes or the connection is lost.
- If Brisa is killed, the `ssh` of an open tunnel may stay until its connection ends.

## Code

`app/core/src/db`: `mod.rs` (commands and the `Driver` interface, the only thing the rest knows), `mysql.rs`, `tunnel.rs`, `store.rs` (connections and their passwords), `queries.rs` (saved queries), `export.rs` (rows as text), `sql.rs` (where statements start and end: what runs and what the box shows). `app/client/database`: the cards.

The tests of `db/tests.rs` need a server: `BRISA_TEST_MYSQL=user:password@host:port`, or Docker, which starts one. They make a database of their own and drop it. Without either they are skipped.
