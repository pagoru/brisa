# The panels of Brisa are plugins

Their code in the repository is in `plugins/brisa/<id>/`: a `plugin.json`, and `src/main.tsx` with `export default plugin((brisa) => …)`, as in any plugin. They are built with Brisa, so they start at once and nobody downloads them.

| Plugin | Has |
| --- | --- |
| `project`, `editor`, `terminal` | One panel each |
| `git` | Changes, Log, comparisons, merges, commits and workflow runs |
| `database` | Database, its tables, queries and kinds, and Settings > Databases |
| `preview` | Web Preview and Devtools |
| `ai`, `chat`, `docker`, `http`, `issues`, `problems`, `s3`, `stats`, `tasks`, `todo`, `usage` | One panel each |
| `plugin-tools` | Plugin Tools |

- They add their panels with `brisa.panels.add`, and [what they offer](panels/README.md) with `brisa.plugins.offer`, in `src/offer.ts`.
- What the API does not have, they import from Brisa: [parts.md](parts.md).
- Views keep the names of the panels, so a saved view opens as before.
- Names, order in the rail, shortcuts and settings are still in `app/client`: `plugins/list.ts`, `railEntries.tsx` and the settings schema. They show before any plugin runs, and also while one is off.

## What stays in the program

`app/client` has what several panels share or what works without them: the code editor itself, reading Git, the requests of HTTP, the hidden browser of the preview, and the stores of problems, usage and chat. The offers of Project, Changes, Log, GitHub and Workflows are in `plugins/host/offers.ts`.

Rust such as the MySQL driver, Git and the watchers stays inside the program too, and works only while its plugin is on. WebAssembly has no threads and is slower, and some of it needs the system directly. wasmtime is at 36, the long-term version for the Rust 1.92 that Brisa is built with; 48 and later need 1.95.

## A new panel

1. Make `plugins/brisa/<id>/plugin.json` and `src/main.tsx`.
2. Give it an entry in `plugins/list.ts`, and one in `railEntries.tsx` if it has an icon.
3. Run `node app/plugin-api.mjs`, for what it imports from Brisa.
4. Put its tests beside its code: `deno task test` finds them.
