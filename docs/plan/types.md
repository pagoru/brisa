# TypeScript types

Decided (D23): the idea of [pagoru/ws_plugin](https://github.com/pagoru/ws_plugin) (Mixed Deno Types) is built in and on by default. One TypeScript service checks Deno, Node and browser code in the same repo. No `deno lsp`, no Deno workspaces.

## Scopes

| Scope | Detected by | Files are checked with |
| --- | --- | --- |
| Deno | `deno.json(c)` with `imports`, `importMap` or `compilerOptions`, or next to `main.ts`/`mod.ts` without a `package.json` | `deno` |
| Web | `package.json` + `tsconfig.json` | `web` |
| Deno + `package.json` | both in one folder | `.tsx`/`.jsx` and files without Deno APIs: `web`. The rest: `deno` |
| Shared | Deno files that browser code imports and that need no Deno | `universal` |

- `deno`: Deno globals (`deno types`), Node types, DOM, the import map, and real files for `jsr:`, `npm:` and `https:` modules.
- `web`: the folder's own `tsconfig.json` and `node_modules`.
- `universal`: DOM and ES only.

The status bar shows which one the active file uses. Browser code that imports a Deno-only module is marked as an error. Files outside every scope use `deno`.

## Differences from the plugin

Brisa owns the service, so it resolves modules in memory. It writes no `tsconfig.deno.json` or `tsconfig.universal.json`, edits no `tsconfig.json`, and needs no git exclusions. Only `.brisa/types/` is written (Deno declarations and copies of remote modules).

## Code

`app/core/types/` is a Deno script: `scopes.ts` (rules above), `remote.ts` (`deno info`), `main.ts` (TypeScript language service, JSON lines over stdio). `app/core/src/types.rs` starts it per project. The editor side is `app/client/editor/typescript.ts`.

## Not yet

- Rename, find usages, code actions, auto import, signature help.
- Versions come from `deno info` without the project's `deno.lock`.
- The pinned toolchain ([project-config.md](project-config.md)): it uses the installed Deno.
