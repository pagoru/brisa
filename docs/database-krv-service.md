# How Deno KRV databases work

`app/core/krv` runs in one Deno process per project, started by `app/core/src/krv.rs` when the [card](database-krv.md) first asks for something. They talk in lines of JSON: `{ id, method, key, args }`.

## Permissions

The project's code runs there: its tables, migrations and calls. The process may:

- read and write the project, but not `.git`, and Brisa's own state of it,
- read and write the folder of a file that the user opened from elsewhere,
- read the environment,
- use the network only while the project has a remote database.

It cannot run programs. The two grants are in `krv.json`, next to the settings, and only a choice in the card adds to them. They are taken back when no database needs them.

## The library

The project's imports come from every `deno.json` and `package.json` in it, and from its workspace when only a part of it is open. A folder with its own keeps its own versions.

An import map gives the project's code `shim.ts` in place of deno-krv. It passes on the project's own version, but Brisa decides what `openKRV` opens:

- To read the tables, it opens nothing.
- To look at a database, it opens an empty one in memory and is then pointed at the real one, so nothing is migrated.
- To run a migration, it is the real one.

A `defineKRV` or `openKRV` inside a function is never called by Brisa. What it gets is run as a module of its own, with only the imports and names that it needs, so the app does not start.

When a condition chooses between lists of migrations, as for development and production, a database has the one that it ran most of. A new one has what the app would choose, or else the one for development. The menu beside the migrations, or its Settings, choose another. A new migration goes in each list, beside the others of it.

Each database has a worker, which starts again when the code that it depends on changes, since modules load once. Calls and migrations have one of their own, so they can be stopped.

## Files

| File | Contents |
| --- | --- |
| `main.ts`, `service.ts` | What can be asked. Copies, backups, moves and changes of the tables |
| `host.ts`, `engine.ts` | The worker and its open database |
| `shape.ts`, `model.ts` | From a config to the diagram and back; what a migration has to do. The card uses `model.ts` too |
| `source.ts` | Edits TypeScript by its syntax tree, only where it differs |
| `project.ts` | Where the code is, and what is remembered |
| `disk.ts`, `backups.ts` | Whole copies through SQLite, also while the app writes |
| `check.ts`, `fill.ts` | The test, and made-up rows |

State: `krv/<hash of the folder>/` next to the settings, with `state.json` and `copies/`.

## A change of the tables

1. Work out the new text of each file.
2. Back up the database, or copy it aside if backups are off.
3. Write the files, and open the database with the real `openKRV`. It runs the migration, checks the rows and builds the indexes.
4. If that fails, put the files and the database back.

## Tests

`deno test -A --unstable-kv` in `app/core/krv` runs the whole process on projects made for it, with the permissions above.
