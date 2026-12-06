# Architecture sketch

Stack: Rust + Tauri 2 (see [stack-options.md](stack-options.md)).

## Rust backend (Tauri core)

- **Project model:** folder, file tree, file watcher (`notify`), ignore rules, workspace detection.
- **Toolchain manager:** reads the project config, downloads and caches Deno/Node versions, builds the environment for every process. See [project-config.md](project-config.md).
- **Process runner:** tasks and scripts, streams output, detects dev server URLs.
- **PTY:** terminal sessions (`portable-pty`), streamed to xterm.js.
- **Types:** starts the TypeScript service and passes JSON lines to the UI. See [types.md](types.md).
- **Git:** CLI + fast status. See [git.md](git.md).
- **Settings:** user and project settings files.

## Web UI (frontend)

- **Shell:** Islands layout, tool window strips, commands, keymap.
- **Editor:** CodeMirror 6 + TypeScript service client. See [editor-engine.md](editor-engine.md).
- **Terminal:** xterm.js.
- **Run panel, git panels, search.**
- **Preview:** second web view in the same window (or a separate window as fallback).
- **Theme:** CSS variables from one token file.

## Deno vs Node

Type environments are chosen per file: see [types.md](types.md).

- If both config kinds exist, show both task lists.
- Package manager for scripts: from the project config, else from the lockfile (`deno.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`).
