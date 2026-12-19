# Package completion (@std, JSR and npm)

A name that is not imported yet is also looked for in the Deno standard library, on [JSR](https://jsr.io) and on [npm](https://www.npmjs.com): on Ctrl+Space, and, by default, when typing stops for about half a second on a word of three letters or more (`registry.trigger`: `typing` or `manual`).

## Use

1. Type a name of at least two letters on its own, such as `parseArgs` or `express`, and press Ctrl+Space.
2. While it searches, the footer of the popup shows a spinner for each registry (`@std`, `JSR`, `npm`), then how many each found, or that it failed. With no popup yet, the same shows in a small box above the cursor.
3. After what the project already offers (local names, then installed libraries) come the headings, each marked with a ⌕: **Deno standard library**, **JSR packages**, **npm packages**. Each row shows the import path at the right.
4. Selecting a row opens a preview card: package, version, GitHub repo, update date, description, score, and exactly what Enter changes. Nothing is written before that.
5. Enter adds the package and the import line (a named import for JSR and `@std`, a default import for npm, after the last import).

## Where it goes

The nearest config at or above the open file decides, and `deno.json` wins over `package.json` in one folder.

| Project | JSR, `@std` | npm |
|---|---|---|
| Deno (`deno.json`) | `"@std/cli": "jsr:@std/cli@^1.0.9"` in `imports` | `"express": "npm:express@^5.1.0"` in `imports` |
| Node (`package.json` only) | not offered | `"express": "^5.1.0"` in `dependencies` |

In a Node project, after a new dependency Brisa asks whether to install it, and then runs the project's package manager `install` (pnpm, yarn or bun by the nearest lock file, else npm) in that folder, with the Node pinned in `brisa.json`, as a background task. Only the npm spinner shows. Right after a package is added, the type service reads the config again and fetches that package's types before any other work (in a Node project, after the install ends), so its types show up at once. With no config at all, no search rows are offered. The rest of the file stays as it was.

## What is never searched

Only a standalone word is searched: `cons` on its own line, or `ex` in `const d = ex` or `x + ex`. Never after a member access (`console.log`) or where a name is declared (`const a`, `function f`, `class C`). To disable the search: `registry.enabled`, the two registry toggles, or `registry.trigger` = manual. `registry.delay` (default 450 ms, 100 to 3000) sets the pause before a typed word is searched.

The order is always: local names, then files of the project, then installed libraries, then the registries, which never come before what is already on disk. A word is not looked up when the file declares or imports it (including destructured names and parameters), or when the nearest config lists a package of that name (`deno.json` imports, `package.json` dependencies and `devDependencies`, also from a `package.json` beside a `deno.json`). Names such as `vue-router` match `vueRouter`.

## How it finds names

`@std` is read once and kept 24 hours (`registry/std-index.json`). JSR packages come from a JSR search, then their exports are read, and only packages that really export the name are listed. npm is a search of `registry.npmjs.org` by name, description and keywords: names equal to the word come first, then names that start with it, then the rest in npm's own order. Cache, cancel and timeouts: [registry-cache.md](registry-cache.md).

## Privacy and settings

`registry.enabled` turns everything off; `registry.jsr.enabled` and `registry.npm.enabled` each turn off their registries (Settings > Editor). Requests go to `api.jsr.io`, `jsr.io` and `registry.npmjs.org`, and carry only the typed word. Set `registry.trigger` to `manual` to send a word only on Ctrl+Space. No telemetry. Not used in web files. Crates for Rust are not included.

## Code

`app/core/src/registry.rs` (requests, cache, config edits, install), `registry_scan.rs` (export scan, import placement, JSON edits), `app/client/editor/registry.ts` and `registryStatus.ts` (source, card, footer).
