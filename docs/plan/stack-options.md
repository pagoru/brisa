# Stack options

Goal: fast, light, low boilerplate, Linux/macOS/Windows, and a web view for previews. Rust is the leading candidate.

## Options

| Option | UI | Speed / memory | Boilerplate | Web preview | Notes |
| --- | --- | --- | --- | --- | --- |
| **A. Rust + GPUI** | GPU-rendered native (Zed's framework) | Best | Low, one language | Needs a separate native web view (`wry`) in a child window | Built for code editors; proven by Zed. Being split out of the Zed repo, API still moving, docs thin. |
| **B. Rust + Tauri 2** | HTML/CSS/TS in the OS web view, Rust backend | Good (small binary, ~web app memory) | Medium, two languages | Native, trivial | Easiest Islands styling with CSS. Editor in web (CodeMirror 6 or Monaco). Web view engines differ per OS (WebKit, WebView2, WebKitGTK). |
| **C. Rust + Iced / Slint / egui** | Native, Rust | Very good | Low to medium | Separate native web view | General toolkits; a code editor widget, text shaping and LSP UI must be built. More work than A. |
| **D. Electron** | Web | Worst (100+ MB RAM baseline) | Low | Native | What VS Code uses. Conflicts with the "light" goal. |
| **E. Fork an existing editor** (Zed, Lapce) | Native Rust | Best | Low at start, high to maintain a fork | Must be added | Zed already has LSP, terminal, git, tasks. Big codebase, GPL/AGPL license applies to the fork. |

## Shared pieces (any Rust option)

- Text buffer: `ropey` or a rope like Zed's.
- Highlighting: `tree-sitter`.
- LSP: `deno lsp`, `typescript-language-server`, over `tower-lsp`-style clients or `lsp-types`.
- Terminal: `alacritty_terminal` (emulation) + `portable-pty` (process).
- Web view: `wry` (same engine Tauri uses).
- Git: `gix` (pure Rust) or shell out to `git`.
- File watching: `notify`.

## Recommendation (to confirm)

- **If speed and the native feel matter most:** A (Rust + GPUI). Closest to "fast and light", one language, but more risk while GPUI stabilizes.
- **If shipping something usable quickly matters most:** B (Tauri 2 + CodeMirror 6). Fastest to build the Islands look and the preview; less "native" speed.
- E (fork Zed) gets the most features on day one but means owning a very large codebase.

The choice is open question Q1 in [open-questions.md](open-questions.md).
