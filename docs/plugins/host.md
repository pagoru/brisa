# How plugins in TypeScript run

For working on Brisa itself. The code is in `app/client/plugins/host/` and `app/core/src/plugins/`.

## From files to a running plugin

1. `plugins_read` (`mod.rs`) gives the text files of each plugin: the user's (`plugins/` beside `settings.json`) and the installed ones (the data folder). A watcher says when one changes.
2. `host.ts` keeps an `Item` for each and decides which run: on, agreed to, and with what they need. Text in an open editor counts before what is on the disk.
3. `compile.ts` turns the files into one module with [sucrase](https://github.com/alangpierce/sucrase): types and JSX go, lines stay. Imports of React, CodeMirror and `@brisa/api` lead to the copies of Brisa (`given.ts`).
4. The window's rules refuse `eval` and foreign scripts, so `plugin_code` serves the module from `brisa-plugin://`, and the window imports it.
5. `start` runs once for each open project, with a `brisa` of its own (`brisa/`).

The panels of Brisa come first and already built: `officials` in `official.ts`. A copy that the user edits takes the place of one ([moving.md](moving.md)).

## Taking it back

Everything a plugin adds goes through `registry.ts`, with who added it. Stopping one calls all its `Off`s. When the code changes, the new one starts first in a shell: if it fails, the old one keeps running.

## Where things show

| File | What |
| --- | --- |
| `window.tsx`, `rail.tsx` | Styles, title bar, rail, toasts |
| `cards.ts` | Panels, and changes to those of others |
| `editor.ts`, `providers.ts` | Marks, extensions, completion |
| `menus.ts`, `keys.ts`, `actions.ts` | Menus, keys, buttons of tabs |
| `slots.ts` | The names of the slots. `<PluginSlot>` draws one |
| `hooks.ts` | `through` goes around what Brisa does |
| `offers.ts` | What the panels of Brisa offer |
| `kit.tsx` | The components |

`market.ts` and `listed.ts`, one folder up, read the list of the repository and install; the files and checksums are in `market.rs`.

## The types

`@brisa/api` is written from the blocks `ts api` of these pages, and the API panel from those and `rust api`: after changing one, run `node app/plugin-api.mjs`. It also writes `host/parts.ts` and `api/parts.json`, for [copies of the panels](parts.md).
