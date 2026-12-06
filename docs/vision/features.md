# Features

Grouped by priority. **P0** is needed for the first usable version, **P1** soon after, **P2** later.

## Editor

- P0: open a folder as a project, file tree, tabs, split panes.
- P0: syntax highlighting (TS, TSX, JS, JSON/JSONC, CSS, HTML, Markdown).
- P0: language intelligence through LSP: Deno LSP (`deno lsp`) for Deno projects, TypeScript language server for Node and web projects. Completion, hover, diagnostics, rename, format.
- P0: Ctrl/Cmd+click on imports and symbols, go to definition and references, including into `node_modules`, Deno deps (JSR, npm, remote) and built-in lib types.
- P0: find in file, find in project, go to file, go to symbol.
- P1: multi-cursor, code folding, bracket matching, minimap off by default.
- P2: refactorings beyond what the LSP offers.

## Tasks and scripts

- P0: read `deno.json` / `deno.jsonc` and list its `tasks`.
- P0: read `package.json` and list its `scripts`.
- P0: run a task with one click or shortcut, output in a run panel, stop and restart.
- P1: support workspaces (Deno workspaces and npm/pnpm workspaces) with nested config files.
- P1: run configurations saved per project (env vars, args, working directory).

## Toolchain pinning

- P0: per-project Deno and Node versions in a project file. Every terminal, task and LSP runs with those versions. See [../plan/project-config.md](../plan/project-config.md).

## Terminal

- P0: integrated terminal with tabs, using the user's default shell.
- P1: split terminals, clickable file paths and URLs in output.

## Web preview

- P0: embedded web view panel that opens a URL (for example `http://localhost:5173`).
- P0: auto-detect dev server URLs printed by a running task and offer to open them.
- P1: reload on save, device size presets, open DevTools for the preview.

## Themes

- P0: Darcula Islands only (see [look-and-feel.md](look-and-feel.md)).

## Version control

- P0/P1: JetBrains-style git, see [../plan/git.md](../plan/git.md).

## Later or dropped

- Debugger: not needed for now, maybe later as an optional feature.
- Extensions: dropped for now.
- Settings sync.
