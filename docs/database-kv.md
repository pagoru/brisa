# Deno KV databases

The [Database card](database.md) shows what is in a Deno KV database: its entries by the parts of their keys. There are no tables to draw. For databases of deno-krv, which have them, see [Deno KRV](database-krv.md).

It is off until **Settings > Databases** turns it on. The card offers that in a project that calls `Deno.openKv`. The project's own Deno opens the database, so nothing else is needed.

## Which database

The list has the one that the project's code opens, the others in the project and what was opened before. `Deno.openKv()` without a path opens one that Deno keeps outside the project: **Add… > Deno's Own for This Project**. Add… also makes one, opens a file of any name, or connects to a remote one, as of Deno Deploy, with its access token.

A database that was not used here before starts with its setup, filled in with what was found. **Set Up…** in its menu asks again.

## Entries

- The list at the left goes into the keys, one part at a time. `prefix` takes a key, as `["orders", "id1"]`, and `filter` an expression, as `value.total > 50`.
- **Fields as columns** shows the fields of objects. Double-click changes one; **Save Changes** sends them all.
- **Entry** has the whole value as TypeScript, with `Date`, `Set`, `Map`, `bigint`, `Uint8Array` and `Deno.KvU64`. It is read, never run. The kind, the size and when it expires are beside it.
- An entry that changed since you read it is reported, not overwritten.
- **Its id is also in** lists other entries with the same id. Deleting one offers to delete those too.
- **Watch** shows each change that the app makes to an entry.

When entries such as `["users_by_email", email]` lead to others, Brisa sees it in the data. The header of `email` tells so, and a change of the field changes that entry in the same commit. Settings turns it off.

What the app did shows every 5 seconds, or with **Refresh**.

## Calls

**Code** has files of the folder `calls`, next to the file with `Deno.openKv`. `kv` is the database that shows, whichever the app opens. The last expression is the answer. A call that writes asks first. **To Code** writes what you see as a call.

## Copies, backups and test

- **Try on a Copy** leaves the database alone.
- **Backups** are made once a day and before entries are cleared, in `backups` next to the database, which git ignores. Each can be opened as a copy or restored.
- **Clear Database…** backs up and deletes everything.
- **Test** reads everything and tells what does not fit: keys of mixed kinds, values unlike the others, entries that lead to one that is gone, sizes near the limit. It can also add made-up entries.

## Settings of a database

The gear in the list: name, file, token, refresh, read only, asking, backups. They stay on this computer. The file that opens the database goes in `brisa.json`, for everyone, once it is changed:

```jsonc
{ "kv": { "app": "src/db/kv.ts" } }
```

## Limits

- Remote databases open read only until their settings say otherwise, have no backups, and refresh only when asked. They do not tell when an entry expires or how many there are.
- Saving an entry of a remote one makes it stay for good, unless you give it a time.
- In a big database, finding entries with the same id stops after a while and says so.

How it works: [database-kv-service.md](database-kv-service.md).
