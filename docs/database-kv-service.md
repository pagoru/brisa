# How Deno KV databases work

`app/core/kv` runs in one Deno process per project, as [the one of Deno KRV](database-krv-service.md) does: the same `app/core/src/krv.rs` starts it, with the same permissions and lines of JSON. They share `app/core/krv/` for files, backups, workers and edits of code. Its state is in `kv/<hash of the folder>/` and its grants in `kv.json`, next to the settings.

## Files

| File | Contents |
| --- | --- |
| `main.ts`, `service.ts` | What can be asked. Which databases there are, copies, backups and moves |
| `entries.ts` | Lists, saves and deletes entries, and works out which ones lead to others |
| `value.ts` | Values as TypeScript text and back, with a parser of its own. The card uses it too |
| `keys.ts`, `file.ts` | Keys as bytes, to read from the SQLite file what Deno does not tell: expiry, counts and the next part of a key |
| `ids.ts` | What looks like an id, and new ones of the same kind |
| `runner.ts` | The worker of a call, where any `Deno.openKv` gives the database that shows |

## Finding the database

`source.ts` of KRV looks for `Deno.openKv` and reads its path from the code. If code works it out, only that expression is run, in a worker. Without a path, Deno keeps the file by the address of the nearest `deno.json`, which `krv.rs` works out from `deno info`.

## Entries that lead to others

From a sample of the entries: when most of those under a prefix have a key that ends in a field of an entry, and that entry's id or a copy of it as value, it is a rule. A save changes both in one atomic commit, with a check of each version.

## Locks

The service keeps the database open while the app uses it. Never open a database file with `Deno.open` or `Deno.readFile` there: closing it drops the locks that the process has on it, and then an app that closes the database deletes the log that is still in use. Only `node:sqlite` may read it.

## Tests

`deno test -A --unstable-kv` in `app/core/kv`. With `DENOKV` set to a [denokv](https://github.com/denoland/denokv) program, it also tests a remote database.
