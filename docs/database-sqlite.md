# SQLite databases

The [Database card](database.md) opens any SQLite file, draws its tables, changes them, and reads and writes their rows. SQLite is part of Brisa, so there is nothing to install.

It is off until **Settings > Databases** turns it on. The card offers that in a project that has an SQLite file or migrations in SQL. It works as [Deno KRV](database-krv.md) does; this page has what is different.

## Which database

The list has the one that the project's code opens, the others in the project and what was opened before. **Add…** makes one or opens a file of any name. A `.sqlite` or `.db` file opened in the Editor has a button for it.

A database that was not used here before starts with its setup, filled in with what was found: the folder with the migrations, the file that the app imports, and its settings. **Not Now** opens it as it is. **Set Up…** in its menu asks again.

Looking at a database never changes it.

## Tables

- Double-click an empty place for a new table. Type a column in one line: `price real`, `status new|paid`, `stock integer = 0`, `note?`, `user_id`.
- Drag the dot of a table onto another to relate them. That is a foreign key with an index.
- New tables are `STRICT`. Choices, yes or no, dates and JSON are kept by a `CHECK`.
- Changes are a draft until **Apply…**, which shows the SQL, asks what the rows without a value get, and backs up first. All of it runs or nothing does. **Undo** takes back the last one.
- What SQLite cannot change in place makes the table again and copies its rows, with its indexes, views and triggers.
- Some tables have what the diagram cannot write again, such as columns worked out from others or keys of several columns that others refer to. The panel at the side says so. They only take changes in place. Those of a module, as full text search, change with a query.

## Migrations

Each change writes a file of plain SQL to the project, `db/migrations/2026-12-23--001--add-orders-status.sql`. A table named `migrations` in the database has the ones that ran.

In TypeScript and JavaScript projects the first one also writes `db/mod.ts`: it opens the database with `node:sqlite`, runs what is missing and exports `db`. It works in Node 22.13 or newer and in Deno 2.2 or newer. It is yours to change.

A database whose tables no migration made is changed directly. **Use Migrations** writes its tables as the first one. Tables of migrations that another tool runs show too, but Brisa does not run those files.

The tab **Migrations** shows when each ran and runs the missing ones.

## Rows and queries

- **Rows**: `where` takes a condition in SQL. Double-click changes a value. Deleting tells which rows go along.
- **Query**: files in the folder `queries`, next to the file that the app imports. Drop a table there to start one. A name such as `:user` gets a box for its value. **Plan** tells how SQLite finds the rows, and marks what reads a whole table. A query that changes something asks first.

## Copies, backups and test

**Try on a Copy**, **Backups**, **Clear Database…** and **Test** are as in Deno KRV. A backup is a whole SQLite file that any tool opens. **Compact** in Test gives back the free space. Backups follow a database to its new name, and deleting its file makes a last one.

## Settings of a database

The gear in the list: name, file, relations, journal, waiting, refresh, read only, asking, backups. They stay on this computer, except for the journal, which is of the file.

The paths go in `brisa.json`, for everyone:

```jsonc
{ "sqlite": { "migrations": "src/db/migrations", "app": "src/db/mod.ts" } }
```

## Limits

- No remote databases, as Turso, and no encrypted files.
- Values over 64 KB are cut in the grid, and are not copied or changed there. Bytes are only shown.
- Changes of tables that were not applied are lost when the card closes.

How it works: [database-sqlite-code.md](database-sqlite-code.md).
