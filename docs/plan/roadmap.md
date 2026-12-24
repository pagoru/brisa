# Roadmap

Draft phases.

## Phase 0: first shell (built)

- Tauri 2 window with React, Islands Darcula and the Monaco font.
- Card layout saved per project.
- Open a folder, file tree, CodeMirror editor with highlighting, save.
- Terminal card.
- Mixed Deno types: errors, hover, completion, go to definition ([types.md](types.md)).

## Phase 1: usable shell

- Project config file and toolchain manager (pinned Deno/Node). Built.
- Terminal using the pinned toolchain. Built.
- Create, rename and delete files; go to file; command palette.
- Prettier format on save.
- Spike: second web view for the preview.

## Phase 2: Deno and web workflow

- `deno.json` tasks and `package.json` scripts panel, run/stop.
- Rename, find usages and code actions in the TypeScript service.
- Web preview panel with dev server URL detection.
- Find in project, go to file/symbol.
- Git phase 1 ([git.md](git.md)).

## Phase 3: daily driver

- Git phase 2.
- Background tests and local GitHub workflows.
- Docs card.
- Keymap file, run configurations.
- Packaging and auto-update for Linux, macOS and Windows.

## Later (optional)

- Debugger.
- Plugins: see [../plugins/moving.md](../plugins/moving.md).
- iPhone client (remote workspace).
