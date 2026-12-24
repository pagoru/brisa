# Decisions

Answered questions, newest last. Each links to the doc with details.

| # | Topic | Decision |
| --- | --- | --- |
| D1 | Stack | **Rust + Tauri 2.** Rust backend, web UI in the OS web view. GPUI, other Rust toolkits and a Zed fork are dropped. See [stack-options.md](stack-options.md). |
| D2 | Editor engine | Web-based. Recommended: **CodeMirror 6** with our own LSP client. See [editor-engine.md](editor-engine.md). |
| D3 | Languages | TS/JS for Deno, Node and the browser, plus JSON, CSS, HTML, Markdown. LSP from day one, including go to definition into imports, `node_modules`, Deno std/JSR/npm deps and built-in lib types. |
| D4 | Toolchain pinning | Each project pins its Deno and Node versions in a project file. Every terminal, task, LSP and debugger started from that project uses the pinned versions, never the global ones. See [project-config.md](project-config.md). |
| D5 | Debugger | Not needed. Out of scope for now; maybe later as an optional feature (Deno and Node both support the V8 inspector, `--inspect`). |
| D6 | Git | Required, with an easy JetBrains-style UI. See [git.md](git.md). |
| D7 | Extensions | Dropped at first, replaced by D24. |
| D8 | Theme | Darcula Islands only for now. No light theme or theme import yet. |
| D9 | Font | Monaco as the editor font (see note in [../vision/look-and-feel.md](../vision/look-and-feel.md)). |
| D10 | Name | **Brisa** (Spanish for sea breeze), working name for now. See [names.md](names.md). |
| D11 | License | Private repo, MIT license (`LICENSE` at the root). |
| D12 | Layout | Cards that always fill the window (no floating, no pop-out), restored per project on reopen. See [../vision/cards.md](../vision/cards.md). |
| D13 | Tests | Run tests and GitHub workflows (via `act` + Docker) in the background, on demand and configurable (no fixed interval), show status. See [background-tests.md](background-tests.md). |
| D14 | Docs | Docs card to read/edit docs from this or other repos. No Claude/AI integration. No Vim mode. See [docs-assistant.md](docs-assistant.md). |
| D15 | Frontend | **React** for the UI. CodeMirror 6 confirmed. |
| D16 | Project config | `brisa.json` at the root, committed. Pins Deno, Node, package manager and TypeScript. Missing runtimes download automatically. No Bun. |
| D17 | Editor details | WebStorm keymap. Prettier for formatting (format on save). Tasks in their own run panel/card. |
| D18 | Languages | The whole web stack: TS, JS, JSX/TSX, JSON/JSONC, YAML, HTML, CSS/SCSS, Markdown, SVG; images open as a rendered preview. |
| D19 | Preview | View, reload, device sizes and DevTools. OS web engine is fine. |
| D20 | Git | Commit, diff, branches, push, pull, as simple as WebStorm. |
| D21 | Platforms | macOS first, Linux close second, Windows later. Distribution: GitHub releases, Homebrew later. No telemetry for now. |
| D22 | Repo layout | `app/client` holds the React UI, `app/core` the Rust (Tauri) backend. |
| D23 | Types | The Mixed Deno Types idea is the default: one TypeScript service with per-scope environments, instead of `deno lsp` (replaces that part of D2/D3). See [types.md](types.md). |
| D24 | Plugins | An API for the whole app in TypeScript and Rust, every panel as a plugin, and plugins published in the official repository. Designed in [../plugins/](../plugins/README.md), not built yet. |
| D25 | Plugins, details | They live in `plugins/` of this repository, and each one is approved by hand after automatic checks. Any Git address also works, with a warning. TypeScript reaches the whole window, Rust is sandboxed. The manager is a page of Settings. Everything is a plugin, also Project, Editor, Terminal, Git, Views and the parts of the header; the first four are the essentials, on from the start, and can be turned off. The first start proposes the Web set; an update asks once, all picked. Updates by button, or by themselves as an option. The Rust of official panels stays in the program for now. |
| D26 | API style | In TypeScript, factory functions with closures. No classes. |
