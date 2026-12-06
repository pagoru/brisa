# Architecture sketch

Stack: Rust + Tauri 2 (see [stack-options.md](stack-options.md)).

## Rust backend (Tauri core)

- **Project model:** folder, file tree, file watcher (`notify`), ignore rules, workspace detection.
- **Toolchain manager:** reads the project config, downloads and caches Deno/Node versions, builds the environment for every process. See [project-config.md](project-config.md).
- **Process runner:** tasks and scripts, streams output, detects dev server URLs.
- **PTY:** terminal sessions (`portable-pty`), streamed to xterm.js.
- **Language servers:** starts `deno lsp` / TS language server with the pinned toolchain, bridges JSON-RPC to the UI.
- **Git:** CLI + fast status. See [git.md](git.md).
- **Settings:** user and project settings files.

## Web UI (frontend)

- **Shell:** Islands layout, tool window strips, commands, keymap.
- **Editor:** CodeMirror 6 + LSP client. See [editor-engine.md](editor-engine.md).
- **Terminal:** xterm.js.
- **Run panel, git panels, search.**
- **Preview:** second web view in the same window (or a separate window as fallback).
- **Theme:** CSS variables from one token file.

## Deno vs Node detection

1. If `deno.json` or `deno.jsonc` exists, treat the folder as a Deno project and start `deno lsp`.
2. Else if `package.json` exists, treat it as Node/web and start the TS language server.
3. If both exist, show both task lists; LSP choice per folder is a setting.
4. Package manager for scripts: from the project config, else from the lockfile (`deno.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`).
