# Features

Grouped by priority. **P0** is needed for the first usable version, **P1** soon after, **P2** later.

## Editor

- P0: open a folder as a project, file tree, tabs, split panes.
- P0: syntax highlighting (TS, TSX, JS, JSON/JSONC, CSS, HTML, Markdown).
- P0: language intelligence through LSP: Deno LSP (`deno lsp`) for Deno projects, TypeScript language server for Node projects. Completion, go to definition, hover, diagnostics, rename, format.
- P0: find in file, find in project, go to file, go to symbol.
- P1: multi-cursor, code folding, bracket matching, minimap off by default.
- P2: refactorings beyond what the LSP offers.

## Tasks and scripts

- P0: read `deno.json` / `deno.jsonc` and list its `tasks`.
- P0: read `package.json` and list its `scripts`.
- P0: run a task with one click or shortcut, output in a run panel, stop and restart.
- P1: support workspaces (Deno workspaces and npm/pnpm workspaces) with nested config files.
- P1: run configurations saved per project (env vars, args, working directory).

## Terminal

- P0: integrated terminal with tabs, using the user's default shell.
- P1: split terminals, clickable file paths and URLs in output.

## Web preview

- P0: embedded web view panel that opens a URL (for example `http://localhost:5173`).
- P0: auto-detect dev server URLs printed by a running task and offer to open them.
- P1: reload on save, device size presets, open DevTools for the preview.

## Themes

- P0: built-in Darcula Islands theme (see [look-and-feel.md](look-and-feel.md)).
- P1: light theme and user themes from a simple file format.

## Version control

- P1: git status in file tree, diff view, commit, push, pull, branches.
- P2: blame, history, merge conflict tool.

## Later

- Debugger (Deno and Node through the Chrome DevTools Protocol / DAP).
- Extensions or plugins.
- Settings sync.
