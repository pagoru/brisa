# How the SQLite databases work

The panel: [database-sqlite.md](database-sqlite.md).

## Code

`app/core/src/sqlite`, over the `rusqlite` crate with SQLite inside:

| File | What it does |
|---|---|
| `mod.rs` | The one command, `sqlite`: a project, a database in it and what is asked |
| `service.rs` | The databases of a project, and everything the card asks (`Ask`) |
| `file.rs` | Opening, snapshots, replacing a file, the guard of the project's SQL |
| `schema.rs` | What a database is made of |
| `rows.rs` | Pages of rows, changes, queries |
| `backups.rs` | `backups/` next to the database |
| `project.rs` | Paths, `brisa.json`, migrations, `diagram.json` and the state of this computer |
| `mod.ts.txt` | The file that a project gets to open its database |

`app/client/database/sqlite`: `schema.ts` makes the diagram from what the core tells, reading `CREATE TABLE` with `sql.ts`. `model.ts` has the tables, what changed between two of them and the migration. The other files are the panel.

## Safety

- Looking uses a connection that can only read. The first writes are the setup's, or a backup.
- The project's SQL runs behind SQLite's authorizer: no `ATTACH`, no `VACUUM INTO`, no extensions, and no `BEGIN` or `COMMIT`, as Brisa runs all of it in one transaction.
- Without migrations run, the diagram shows what they would make: they run in an empty database in memory, with a time limit.
- A query runs read only first. If it would change something, the card asks and runs it again.
- A value that another program changed since it was read is told, not written over.

## A change of the tables

1. Back up, if that is on.
2. Write the migration to the project.
3. In one transaction with foreign keys off: run it, check every reference and view, and note it in `migrations`.
4. If a step fails, the transaction and the file are taken back.
5. Save `diagram.json`, and for the first one the app's file and `.gitignore`.

For a file without migrations, only new problems stop a change, not those it had.

**Undo** goes back to that backup and takes back the files, unless they changed since. It lasts until the next change or until Brisa closes.

## Files

- Migrations are recognized by their names, `YYYY-MM-DD--NNN--name.sql`.
- What is only of this computer is in the folder `sqlite` next to `settings.json`, by project: names, settings, opened files and copies.
- Files of Deno KV are SQLite too, and are left out.

## Tests

- `cargo test sqlite` in `app/core`: real files in a temporary folder.
- `sqlite/model.test.ts`: changes of tables, run on a real SQLite.
