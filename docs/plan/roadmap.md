# Roadmap

Draft phases. Dates come after the remaining open questions are answered.

## Phase 0: decisions (now)

- Answer what is left in [open-questions.md](open-questions.md).
- Pick the name.
- Spike (a day or two): Tauri window + CodeMirror + xterm.js + second web view on Linux, macOS and Windows.

## Phase 1: usable shell

- Window with Darcula Islands look, free card layout, Monaco font.
- File tree, editor tabs, syntax highlighting.
- Project config file and toolchain manager (pinned Deno/Node).
- Integrated terminal using the pinned toolchain.

## Phase 2: Deno and web workflow

- `deno.json` tasks and `package.json` scripts panel, run/stop.
- Deno LSP and TS language server, click-through into deps and lib types.
- Web preview panel with dev server URL detection.
- Find in project, go to file/symbol.
- Git phase 1 ([git.md](git.md)).

## Phase 3: daily driver

- Git phase 2.
- Background tests and local GitHub workflows.
- Docs card with Claude chat.
- Keymap file, run configurations.
- Packaging and auto-update for Linux, macOS and Windows.

## Later (optional)

- Debugger.
- Extensions.
- iPhone client (remote workspace).
