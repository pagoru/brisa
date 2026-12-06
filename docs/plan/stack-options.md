# Stack

**Decided: Rust + Tauri 2** (see [decisions.md](decisions.md), D1).

## Why Tauri

- One Rust backend for files, processes, PTY, git, LSP and debugger plumbing.
- UI in HTML/CSS/TS: the Islands look is easy to build with CSS, and the preview is a web view anyway.
- Small binaries and much lower memory than Electron, since it uses the OS web view.

## Trade-offs to watch

- The OS web engine differs per platform: WebKit (macOS), WebView2/Chromium (Windows), WebKitGTK (Linux). Test the UI on all three.
- Rendering big files and fast typing in a web view is slower than a native GPU editor. CodeMirror 6 handles this well (viewport rendering).
- The web preview panel needs a second web view inside the same window. Tauri 2 supports multiple webviews per window, but at the time of writing it sits behind the `unstable` feature flag. Fallback: a separate preview window.

## Building blocks

| Area | Pick (proposed) |
| --- | --- |
| Shell | Tauri 2 |
| UI framework | React (D15) |
| Editor | CodeMirror 6 ([editor-engine.md](editor-engine.md)) |
| Terminal UI | xterm.js |
| Card layout | `dockview` or similar, see [../vision/cards.md](../vision/cards.md) |
| Local CI | `act` + Docker |
| PTY | `portable-pty` (Rust) |
| LSP | Rust process manager, JSON-RPC bridged to the UI |
| Git | `git` CLI first, `gix` for fast status |
| File watching | `notify` |
| Frontend tooling | Deno (`deno task`, Vite through Deno) |

## Dropped options

- **Rust + GPUI:** fastest, but unstable API and no web view.
- **Iced / Slint / egui:** a code editor widget would have to be built from scratch.
- **Electron:** too heavy.
- **Fork Zed:** too much code to own, GPL/AGPL.
