# Architecture sketch

Draft only. Final shape depends on the stack choice.

## Components

- **App shell:** windows, layout of islands, tool window strips, commands, keymap.
- **Editor:** rope buffer, tree-sitter highlighting, cursors, undo, rendering.
- **Project model:** folder, file tree, file watcher, ignore rules, workspace detection.
- **Task runner:** parses `deno.json(c)` `tasks` and `package.json` `scripts`, spawns processes, streams output, detects dev server URLs.
- **Terminal:** PTY + terminal emulator + renderer.
- **Language client:** starts and talks to language servers (Deno LSP, TS server, CSS, HTML, JSON).
- **Preview:** native web view panel, URL bar, reload.
- **Theme engine:** loads theme files, exposes color tokens to UI and editor.
- **Settings:** user and project settings files (TOML or JSON).
- **Git:** status, diff, commit (phase 3).

## Deno vs Node detection

1. If `deno.json` or `deno.jsonc` exists, treat the folder as a Deno project and start `deno lsp`.
2. Else if `package.json` exists, treat it as Node and start the TS language server.
3. If both exist, show both task lists and let the user pick the LSP per folder (setting).
4. Package manager for scripts: detect from lockfile (`deno.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`).
