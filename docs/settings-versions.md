# Settings versions and migrations

`settings.json` and `settings.local.json` hold a `version`: which names their settings have. It goes up only when a setting is renamed, removed or changes what its values mean, so it is not Brisa's own version. A file without one is version 1.

Settings shows the version below "Open settings.json"; hover it for each file and for the version this Brisa writes.

## Opening a file

| The file is | Brisa |
| --- | --- |
| Older | Renames and removes settings on start, sets `version`, and keeps comments and order. If a name changed or went, the old file stays beside it as `settings.json.v<version>` |
| The same | Leaves it alone |
| Newer | Uses what it knows and keeps the rest. It never lowers `version` |

If the file cannot be written, old names still work: every read resolves them.

A project's [`brisa.json`](project-settings.md) is committed and shared, so its `settings` are read with old names but the file is never rewritten.

## Switching between builds

- A name this Brisa does not know is kept and listed in Settings under "entries from another version of Brisa", without the red dot. A name close to one it knows is a typing mistake and stays a problem.
- In a file of a newer version, values this Brisa does not take are listed the same way.
- After a rename, an older Brisa does not find the setting and uses the default. What it then saves under the old name counts: the file was already migrated, so that entry is the later one, and the newer Brisa takes it over.
- Builds from before this feature list `version` itself as an unknown setting. It does no harm.

## Sync

Both sides and their history are migrated in memory [before merging](sync/merging.md), so a setting renamed on one computer and changed on the other is one setting. The higher `version` stays and is never a conflict.

## Renaming or removing a setting

1. Change `app/client/settings/schema.ts`.
2. Add a step at the end of `STEPS` in `app/client/settings/migrations.ts`, with the next number:

```ts
{
  version: 3,
  moves: [
    { from: "old.name", to: "new.name" },
    { from: "files.delaySeconds", to: "files.delayMs", value: (s) => typeof s === "number" ? s * 1000 : undefined },
    { from: "no.longer.a.setting" },
  ],
},
```

3. Update [settings-keys.md](settings-keys.md).

Rules, some of them checked by `migrations.test.ts`:

- Never change a step that is on `master`. If another pull request took the number, take the next one.
- Never use a retired name again.
- When values change meaning, such as seconds to milliseconds, use a new name. Under the same name nobody could tell which Brisa wrote the value.
- `value` gets whatever is in the file, valid or not. `undefined` leaves the default.
- A new setting needs no step. A new option for an existing one, or a wider range, gets a step with `moves: []`, so that older builds do not call it a mistake.
- `app/brisa.sh` and `app/release/brisa.ps1` read `update.auto` and `update.channel` straight from the files. Change them too if those move.
