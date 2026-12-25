# MySQL databases

The [Database card](database.md) draws the tables of a database on any MySQL 8 or MariaDB server, changes them, and reads and writes their rows. It works as [Deno KRV](database-krv.md) and [SQLite](database-sqlite.md) do; this page has what is different.

## Which database

- **Add… > Connection…** connects to a server, also through SSH: see [database.md](database.md).
- The list offers the server that the project names in its Compose file or in `DATABASE_URL` of `.env`. For one of Compose it starts the container.
- The menu at the top of the page has the other databases of the server, and makes new ones.

A database that was not used here before starts with its setup, filled in with what was found: where it is, migrations, the paths of the code, whether the app uses it, and its settings. **Set Up…** asks again.

Only a server on this computer connects by itself. A database in **Production** starts read only, and asks for its name before a change.

## Tables

As in SQLite: double-click for a new table, type a column in one line, drag a dot to relate. Changes are a draft until **Apply…**, which shows the SQL and how each step runs: at once, while the app writes, or copying the rows while writes wait.

It is tried on an empty copy first, and the database is backed up. MySQL keeps each statement as soon as it ran, so a change that stops halfway stays halfway: Brisa says where, and goes on from there once the cause is gone. **Undo** brings the backup back until the next change.

What the diagram does not draw, such as an index of two columns, is listed at the side and stays.

## Migrations

Each change writes a file of plain SQL to the project, `db/migrations/2026-12-23--001--add-orders-status.sql`. The table `brisa_migrations` in the database has the ones that ran.

In TypeScript and JavaScript projects the first one also writes `db/mod.ts`: it connects with `mysql2` to `DATABASE_URL`, runs what is missing, one app at a time, and exports `db`. It is yours to change.

For a database that already has tables, the setup writes them as the first migration, or changes them directly without any.

## Rows and queries

- **Rows**: `where` takes a condition in SQL. A row that someone else changed meanwhile is not overwritten. Deleting tells which rows go along, tried out and taken back.
- **Query**: files in the folder `queries`, next to the file that the app imports. A name such as `:user` gets a box for its value. **Plan** tells how the server finds the rows. A query that changes something asks first.

## Copies, backups and test

- **Try on a Copy** makes another database on the same server. **Keep the Tables** gives its migrations to the project.
- **Backups** are `.sql.gz` files that `mysql` loads, made without holding up the app. They are next to `db/mod.ts`, ignored by git, or next to the settings where the project has no code for it. One over 500 MB is only backed up by hand.
- **Test** reads every row and tells what does not fit: checks, lost references, keys that run out, text that is not `utf8mb4`. It also adds made-up rows.
- **Server** has what runs now, with **Stop**, and the size of each table.

## Settings of a database

The gear in the list. They stay on this computer. The paths go in `brisa.json`, for everyone:

```jsonc
{ "mysql": { "migrations": "src/db/migrations", "app": "src/db/mod.ts" } }
```

## Limits

- Copies, backups and a first migration made from a database have the triggers, functions and procedures, but not the events.
- A migration can have a trigger or a routine as it is, without `DELIMITER`. A `db/mod.ts` from an older Brisa cuts it at its semicolons: delete the file before the next change, and a new one is written.
- Changes that were not applied are lost when the card closes.

How it works: [database-mysql-code.md](database-mysql-code.md).
