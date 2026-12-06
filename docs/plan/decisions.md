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
| D7 | Extensions | Dropped for now. |
| D8 | Theme | Darcula Islands only for now. No light theme or theme import yet. |
| D9 | Font | Monaco as the editor font (see note in [../vision/look-and-feel.md](../vision/look-and-feel.md)). |
| D10 | Name | **Brisa** (Spanish for sea breeze), working name for now. See [names.md](names.md). |
| D11 | License | Private repo, MIT license (`LICENSE` at the root). |
