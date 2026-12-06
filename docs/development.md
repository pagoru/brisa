# Development

## Requirements (macOS)

Rust 1.92 or newer, Deno 2, Xcode command line tools.

## Run

```sh
deno install && deno task tauri dev
```

The first Rust build takes a few minutes. UI changes reload live; Rust changes rebuild and restart the app.

- Type check and build the UI: `deno task build`
- Build the app bundle: `deno task tauri build`

## Code layout

| Path | Contents |
| --- | --- |
| `src-tauri/src/files.rs` | Folder listing, read/write, file watcher, workspace state |
| `src-tauri/src/terminal.rs` | Terminal sessions (`portable-pty`) |
| `src/Workspace.tsx` | Toolbar, cards, status bar, card shortcuts |
| `src/project.ts` | Where new cards open |
| `src/cards/` | Project tree, editor, terminal |
| `src/editor/` | CodeMirror setup, theme, keymap |
| `src/tokens.css` | All theme colors |

## Behavior

- The last project reopens on launch.
- Layout, open files, cursor positions and expanded folders are saved in `<project>/.brisa/workspace.json`. The folder ignores itself in git.
- Files save on Cmd+S, on focus loss and after a short pause. A file changed on disk is reloaded if unedited, and never overwritten without asking.
- Terminals restart as new shells when a project reopens.

## Shortcuts (macOS)

| Keys | Action |
| --- | --- |
| Cmd+O | Open folder |
| Cmd+S | Save |
| Cmd+W | Close tab |
| Cmd+1 | Show Project card |
| Option+F12 | New terminal |
| Cmd+Shift+F12 | Maximize or restore card |
| Cmd+D / Cmd+Backspace | Duplicate / delete line |
| Option+Shift+Up/Down | Move line |
| Ctrl+G | Select next occurrence |
| Cmd+L | Go to line |
| Cmd+F / Cmd+R | Find and replace panel |

## Known gaps

- No creating, renaming or deleting files from the tree (use the terminal).
- No pinned toolchain, language server, git UI or preview yet. See [plan/roadmap.md](plan/roadmap.md).
- Quitting within a second or two of typing can lose those last keystrokes.
- Linux and Windows are untested.
