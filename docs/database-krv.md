# Deno KRV databases

[deno-krv](https://github.com/pagoru/deno-krv) adds tables, relations and migrations to Deno KV. The [Database card](database.md) draws its tables, changes them, and reads and writes their rows. It needs Deno 2.6 or newer.

It is off until **Settings > Databases** turns it on. The card offers that in a project that uses deno-krv.

## Which database

The list has the one that the project's code opens, the others in the project and what was opened before. **Add…** makes one, opens a file of any name or connects to a remote one. Files of other projects open too: their tables are worked out from the rows, which can only be read.

A database that was not used here before starts with its setup, filled in with what was found: its file, the project's tables, migrations and environment, its secrets and settings. **Not Now** opens it as it is. **Set Up…** in its menu asks again.

Looking at a database never changes it. When the project's tables are newer, a bar offers to **Run** what is missing.

## Tables

- Double-click an empty place for a new table. Type a field in one line: `price number`, `email& email`, `status new|paid`, `note?`.
- Drag the dot of a table onto another to relate them. The line shows how many rows are at each end.
- Changes are a draft until **Apply…**, which shows what each does to the rows, asks what the ones without a value get, and writes the migration.
- Applying edits only the lines that change in the project's own files, comments kept. If a step fails, the files and the rows stay as they were. **Undo** takes back the last one.
- A project with migrations for development and others for production has a menu to choose which ones this database gets.
- Tables that code builds, as in a loop, are drawn but change only in the code.

An edit of the files by hand, or by git, shows at once.

## Migrations

The tab **Migrations** shows when each ran here and which are missing. **Run Missing** runs those in order, **Run up to Here** leaves the ones after it. A backup is made first, and a failure puts everything back. Those that ran but are not in the project's list, as of another environment, show below.

## Rows and calls

- The tab **Data** has the rows and calls without the diagram. A database opens on the one of the two that was used last.
- **Rows**: `where` takes values, as `{ status: "paid" }`, and `filter` a function. Double-click changes a value. Deleting tells which rows refer to it.
- **Code**: calls are files in the folder `calls`, next to the file with `openKRV`. Drop a table there to start one. `db` is the database that shows, whichever the app opens. The last expression is the answer. A call that changes rows asks first.

## Copies, backups and test

- **Try on a Copy** touches neither the database nor the files. **Keep the Tables** gives its changes to the project.
- **Backups** are made before each change of the tables and once a day, in `backups` next to the database, which git ignores. Each can be opened as a copy or restored. **Export…** makes one file with a password.
- **Clear Database…**, in its menu and its Settings, backs up and deletes everything. Migrations can run again.
- **Test** reads everything and tells what does not fit: types, relations, indexes, secrets. It can also add made-up rows.

## Settings of a database

The gear in the list: name, file, secrets, read only, asking before changes, backups. They stay on this computer.

The paths of the code go in `brisa.json`, for everyone. Until one is changed there, Brisa finds them by what imports deno-krv:

```jsonc
{ "krv": { "tables": "src/db/schema.ts", "migrations": "src/db/migrations", "app": "src/db/mod.ts" } }
```

The key and the pepper come from the `.secrets` file, from variables of `.env`, or are typed and [kept](secrets.md) as passwords are.

## Limits

- Remote databases have no backups, copies are read row by row, and a change that fails halfway stays.
- Changes of tables that were not applied are lost when the card closes.

How it works: [database-krv-service.md](database-krv-service.md).
