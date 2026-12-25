# MySQL databases: how it works

[database-mysql.md](database-mysql.md) has what it does. The Rust side is in `app/core/src/db/mysql`, over the connections of `db/mod.rs`, and the card in `app/client/database/mysql`.

## Names

A database is `my-<connection>`, or `my-<connection>:<database>` for another one of the same server. What is about it on this computer is in `mysql.json`, next to the settings: its name, where it is, its settings, and what it is a copy of. Opening, holding a row, reading a long value and exporting are the commands of the [Database card](database.md), with the connection's id.

## Tables

`tables.rs` reads `information_schema`, and `structure.ts` makes the drawing from that. What it cannot draw stays as SQL in `more`, or in the `declared` type of a column, so it is written again as it was.

MySQL escapes the expressions of checks and defaults once more, and MariaDB does not. MariaDB also has JSON as `longtext` with a check, and keeps such checks with the column, by the column's first name.

`model.ts` compares two drawings and writes the statements: as few `ALTER TABLE` as it can, those that are instant apart from those that copy. Names of indexes and relations stay when a table is renamed. Views are written again, as MySQL does not follow a rename in them.

## Applying

`mysql_apply` tries the statements on an empty database made from the tables, without their rows, then backs up, writes the file and runs it. `brisa_migrations` has the number of statements that ran of each file, so one that stopped goes on from the next. `GET_LOCK` keeps two apps, or an app and Brisa, from running them together. The `db/mod.ts` that a project gets (`app.ts.txt`) does the same.

Both split a migration alike (`sql::statements` and `split`): a `;` inside the `BEGIN`, `IF`, `CASE` or loop of a trigger or a routine is part of it. `sql.rs` has the texts that both are tried with.

`lock_wait_timeout` ends a change that waits too long for others, so it does not hold up the queries behind it.

## Rows and queries

- Sessions are read only for the server too, until something was agreed to change.
- The statements of a query run in one transaction, so all of them or none. MySQL keeps `CREATE TABLE` and the like at once, also there.
- Deleting is tried in a transaction that is taken back, to tell what goes along.

## Backups

`dump.rs` reads the tables in one consistent snapshot, in pages by their key, and writes what `mysqldump` would. A first line says what it is of. Restoring reads the whole file first, to see that it is not damaged, and keeps a backup of what is there. If loading stops, it puts that one back.

Only the start of a statement says whether it is skipped (the log of the server) or refused (another database): the text of a row can say anything. A `FLOAT` is read as a `DOUBLE`, as the server gives only six digits of it.

## Tests

`BRISA_TEST_MYSQL=user:password@host:port` and an `XDG_CONFIG_HOME` with `test` in its name run the commands against a real server, MySQL or MariaDB. Without them those tests are skipped. `model.test.ts` has the SQL of the changes.
