# Database

The Database card connects to databases and looks inside them. MySQL 8 for now. Open it from the [rail](rail.md) or Search actions.

## Connections

- **Add Connection…** asks for host, port, user, password, an optional database and the encryption. **Test** connects and closes again. Right-click a connection to edit, disconnect or remove it.
- Connections belong to a project and are kept on this computer, in `databases.json` next to `settings.json`. A repository cannot bring one along, and nothing connects until you ask for it.
- Passwords are in the system's keychain: Keychain on macOS, Credential Manager on Windows, the Secret Service (KWallet, GNOME Keyring) on Linux. Without one, or while it is locked, they are asked for when connecting.
- Encryption: **any certificate** hides the traffic but does not prove who answers; **check the certificate** does, with an optional authority file.

## SSH tunnel

Uses the system's `ssh`, so names of `~/.ssh/config`, the agent and `known_hosts` work as in a terminal. The tunnel opens and closes with the connection. An unknown host key is shown and asked about; a changed one is refused.

## Tables

Click a table to open it in a card:

- **Rows**: 200 at a time, in the order of the primary key. Click a header to sort, and write a condition after `WHERE` to filter. Long values are cut: click one to see it whole, up to 5 MB. Double-click works on any value.
- **Structure**: columns, indexes and foreign keys.
- **Create Statement**.

Going far into a big table, or sorting by a column without an index, takes the server as long as it would anywhere. **Cancel** stops it.

## Queries

**New Query** is in the menu of a connection or database. Cmd/Ctrl+Enter runs the statement at the cursor, or the selected one. The text stays with the project's layout.

- The first 1000 rows are shown; the rest is not read.
- The session stays the same between runs, so variables and transactions work.
- **What changes something asks first.** Sessions are read only on the server itself; a statement that could write runs in a writable one only after you confirm it.
- To run a `CREATE PROCEDURE` or another statement with `;` inside, select all of it.

## Limits

- No editing in the grid, no export, no completion of table names.
- If Brisa is killed, the `ssh` of an open tunnel may stay until its connection ends.

## Code

`app/core/src/db`: `mod.rs` (commands and the `Driver` interface, the only thing the rest knows), `mysql.rs`, `tunnel.rs`, `store.rs` (connections and keychain), `sql.rs` (where statements start and end). `app/client/database`: the cards.

The tests of `db/tests.rs` need a server: `BRISA_TEST_MYSQL=user:password@host:port`, or Docker, which starts one. They make a database of their own and drop it. Without either they are skipped.
