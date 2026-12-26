# Installing a missing library

An import of a library that the project does not have shows `TS2307 Cannot find module '@std/fs'`. Ctrl+Space with the cursor anywhere in that import finds the library and installs it. The error's card has an **Install @std/fs…** button that opens the same list.

## What is listed

| Case | Rows |
|---|---|
| A library has exactly that name | It comes first, with a preview. **Search similar libraries** looks for others |
| Deno project, name on npm and on JSR | Both; the first is marked as recommended. JSR's `@hono/hono` is offered for `hono` when both come from the same GitHub repository |
| No library has the name | Known libraries with a close name (`date-fnss`, `zood`). Picking one corrects the import too |
| `package.json` lists it, but it is not in `node_modules` | The library, to run only the install |
| It is in `node_modules` | Nothing: something else is wrong |

A path (`./a`), an alias (`@/a`, `#a`), a URL and `node:` are never taken for a library. `@std/fs/walk` installs `@std/fs`.

## What Enter does

There is no second question: the preview shows what changes.

- **Deno** (`deno.json` is the nearest config): adds `"@std/fs": "jsr:@std/fs@^1.0.24"` to `imports`. The import stays as written, as the config gives the package that name. Deno does not install a version until it has been out for a day, so a newer one is offered as the version before it.
- **Node** (`package.json`): adds it to `dependencies`, and `@types/...` to `devDependencies` when the library has no types of its own and the file is TypeScript. Then the project's package manager runs `install`, as in [registry-completion.md](registry-completion.md). Only npm is searched.

It runs as a background task. If the install fails, the task says why, and the library stays in `package.json`: Ctrl+Space offers the install again.

## Which close names

One wrong letter in a short name, two in a longer one, by the whole name or by the part after the scope. npm packages with under 1,000 downloads a week are left out, as rare names close to a known one are often there to deceive. npm's search misses some slips, so the names with one letter less or two letters swapped are looked up too.

## Privacy and settings

Nothing is sent while typing. Ctrl+Space sends the library's name to `registry.npmjs.org`, `jsr.io` and `api.jsr.io`, and nothing when `registry.enabled` is off. `registry.jsr.enabled` and `registry.npm.enabled` each turn off their registry. Unlike the search for a name, it also works in web files. Answers are kept as in [registry-cache.md](registry-cache.md), except that a name does not exist.

## Code

`app/client/editor/missing.ts` finds the import by its error, makes the rows and the preview. `app/core/src/registry/library.rs` asks the registries (`registry_lookup`) and installs (`registry_add`). Then the type service reads the config again (`prepare` in `app/core/types/main.ts`). To try it against the real registries: `cargo test asks_the -- --ignored --nocapture`.
