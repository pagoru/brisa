# Import path completion

Inside the quotes of `import … from "…"`, `import "…"`, `import("…")`, `require("…")` and `export … from "…"` in TS/JS files, Brisa lists what the specifier can be. It opens when you type in the quotes (and after each `/`), or on Ctrl+Space.

| Typed | Offered |
|---|---|
| nothing | `imports` keys of the governing config, dependencies, `./`, `../` |
| `./`, `../` | files (with extension) and folders of that path |
| `sys` | keys of `imports` that start with it (`"system/"`, `"@std/cli"`) |
| `@std/` | the rest of the keys below that prefix |
| `modules/` | the folders and files there, when `baseUrl` or `paths` of the `tsconfig.json` leads to it |
| `react-dom/` | the subpaths that library exposes (`client`, `server`) |
| `#` | names of `imports` in the project's `package.json` |
| `system/` | for `"system/": "./src/system/"`, the files and folders there, deeper at each `/` |

A prefix key ending in `/` may map outside the project (`"@shared/": "../../../shared/src/"`); the path is relative to the config. A folder row adds its `/` and opens the next list. Files shown are code and data (`.ts .tsx .js .jsx .mjs .cjs .json .wasm`); `node_modules` and dot files are hidden unless you type a dot. [Ignored files](completion-ignored.md) are left out.

A file is written the way the project can import it, in relative paths too: `a.ts` in Deno code and with `allowImportingTsExtensions`, `a.js` with Node's module resolution, else `a`, with the file's name at its right.

## Where the names come from

The nearest `deno.json` or `deno.jsonc` (comments and trailing commas allowed): `imports`, plus the map in `importMap`, plus a `package.json` beside it. For Node, the nearest `package.json`: `dependencies`, `devDependencies`, `peerDependencies`. Registry search (docs/registry-completion.md) does not run inside quotes, except for a library that is [not installed](missing-library.md).

The type service adds:

- `paths` and `baseUrl` of the nearest `tsconfig.json`, with what it `extends` or lists in `references`. Not for code that only Deno runs.
- Subpaths of an installed package: the `exports` of its `package.json`, with patterns (`./icons/*`) as the files that exist and without what it keeps private (`null`). A package without `exports` offers its files. For Deno, `npm:` packages of the config from Deno's cache.
- Subpaths of a `jsr:` package of the config, from the list Deno keeps in its cache.

Aliases that only a bundler knows (`resolve.alias` in a Vite config) are not read.

## Code

`app/client/editor/specifiers.ts` makes the rows and lists the folders. `app/core/types/importPaths.ts` is the type service's part (`importPaths` request); the popup waits up to 2 s for it, 0.3 s for a relative path, then opens without it. Tests are beside both.

## Auto-import uses the alias

When Ctrl+Space adds an import of a file that lives outside the current folder (`../…`), the path is written with the import map's name if one covers it: `"@shared/": "../../../shared/src/"` gives `import { getResponse } from "@shared/utils/response.utils.ts"`, not `../../../../../../shared/src/utils/response.utils.ts`. The longest matching `prefix/` key wins; an exact key that names the file is used as is. Files in the same or a deeper folder keep `./`. Code: `aliasFor` in `app/core/types/scopes.ts`.
