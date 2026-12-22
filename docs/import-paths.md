# Import path completion

Inside the quotes of `import … from "…"`, `import "…"`, `import("…")`, `require("…")` and `export … from "…"` in TS/JS files, Brisa lists what the specifier can be. It opens when you type in the quotes (and after each `/`), or on Ctrl+Space.

| Typed | Offered |
|---|---|
| nothing | `imports` keys of the governing config, dependencies, `./`, `../` |
| `./`, `../` | files (with extension) and folders of that path |
| `sys` | keys of `imports` that start with it (`"system/"`, `"@std/cli"`) |
| `@std/` | the rest of the keys below that prefix |
| `system/` | for `"system/": "./src/system/"`, the files and folders there, deeper at each `/` |

A prefix key ending in `/` may map outside the project (`"@shared/": "../../../shared/src/"`); the path is relative to the config. A folder row adds its `/` and opens the next list. Files shown are code and data (`.ts .tsx .js .jsx .mjs .cjs .json .wasm`); `node_modules` and dot files are hidden unless you type a dot. [Ignored files](completion-ignored.md) are left out.

## Where the names come from

The nearest `deno.json` or `deno.jsonc` (comments and trailing commas allowed): `imports`, plus the map in `importMap`, plus a `package.json` beside it. For Node, the nearest `package.json`: `dependencies`, `devDependencies`, `peerDependencies`. Registry search (docs/registry-completion.md) does not run inside quotes.

## Code

`app/client/editor/specifiers.ts`; tests in `specifiers.test.ts`.

## Auto-import uses the alias

When Ctrl+Space adds an import of a file that lives outside the current folder (`../…`), the path is written with the import map's name if one covers it: `"@shared/": "../../../shared/src/"` gives `import { getResponse } from "@shared/utils/response.utils.ts"`, not `../../../../../../shared/src/utils/response.utils.ts`. The longest matching `prefix/` key wins; an exact key that names the file is used as is. Files in the same or a deeper folder keep `./`. Code: `aliasFor` in `app/core/types/scopes.ts`.
