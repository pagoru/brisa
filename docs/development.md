# Development

## Requirements (macOS)

Rust 1.92 or newer, Deno 2, Xcode command line tools.

To install the app and the `brisa` command, see [install.md](install.md).

## Run

```sh
deno install && deno task tauri dev
```

The first Rust build takes a few minutes. UI changes reload live; Rust changes rebuild and restart the app.

- Type check and build the UI: `deno task build`
- Tests: `deno task test`, and `cargo test` in `app/core`
- Build the app bundle: `deno task tauri build`

## Code layout

| Path | Contents |
| --- | --- |
| `app/core/src/files.rs` | Folder listing, read/write, file watcher, workspace state |
| `app/core/src/git/`, `app/client/git/` | Git: tree colors, title bar branches and the [Git card](git.md) |
| `app/core/src/sync.rs`, `app/client/sync/` | [Settings sync](sync/README.md): git transport and merge |
| `app/core/src/stats.rs`, `app/client/stats/` | [Statistics card](statistics.md) |
| `app/core/src/tasks.rs` | Finds `package.json` and `deno.json` files |
| `app/core/src/terminal.rs` | Terminal sessions (`portable-pty`) |
| `app/core/src/temp.rs`, `app/client/temp.ts` | Temporary projects, see [temp-projects.md](temp-projects.md) |
| `app/core/types/` | TypeScript service, see [plan/types.md](plan/types.md) |
| `app/client/Workspace.tsx` | Cards and card shortcuts |
| `app/client/TitleBar.tsx`, `Dropdown.tsx` | Window header and its menus |
| `app/client/search.ts` | Ranking for Go to file |
| `app/client/glow.tsx` | Project colors and glow |
| `app/client/project.ts` | Where new cards open |
| `app/client/tasks.ts` | Reads scripts and tasks, picks the package manager |
| `app/client/tabs.ts`, `PanelTab.tsx` | Tab menu: close several tabs. Preview tabs |
| `app/client/cards/` | Project tree, editor, terminal |
| `app/client/editor/` | CodeMirror setup, theme, keymap, zoom, hover |
| `app/client/icons.tsx` | File and folder icons |
| `app/client/tokens.css` | All theme colors and the corner radius |
| `app/client/settings/`, `app/core/src/settings.rs` | Settings card, schema, `settings.json` |

## Behavior

- The header shows the current project. Its menu switches between open and temporary projects, lists the history (pin, remove, missing marked), opens a folder or makes a temporary project. Projects in the background keep their terminals running.
- The header and the project glow are described in [window.md](window.md).
- `.idea` is always hidden. What a `.gitignore` ignores (nested too) is left out, unless `files.showIgnored` is on.
- Layout, open files, cursor positions and expanded folders are saved in `<project>/.brisa/workspace.json`. The folder ignores itself in git.
- Files save on Cmd+S, on focus loss and after a short pause (see `files.autoSave` in [settings.md](settings.md)). A file changed on disk is reloaded if unedited, and never overwritten without asking.
- Terminals restart as new shells when a project reopens.
- The file tree shows an icon per file type and git colors: blue modified, green added, red untracked, olive ignored. Shown ignored build folders are tinted orange.
- The Tasks card lists `package.json` scripts and `deno.json` tasks of the project and its sub-projects. Click a name to see it in its file; elsewhere on the row runs it in a new terminal (pinned versions are not applied yet).
- A single click in the file tree opens a preview tab (italic) that the next click replaces. Double-click it, click inside or edit to keep it; `editor.previewTabs` turns this off.
- Right-click a tab to close it, the others, all, or the tabs on one side. In the tree it offers Move to Trash.
- Hovering code shows its type and JSDoc below. An import path shows the module's top comment.
- Typing `${` inside `"..."` or `'...'` in TypeScript or JavaScript turns the quotes into backticks. Cmd+Z undoes it.

## Known gaps

- No creating, renaming or deleting files from the tree (use the terminal).
- No pinned toolchain or preview yet. For what the Git card lacks, see [git.md](git.md). See [plan/roadmap.md](plan/roadmap.md).
- Quitting within a second or two of typing can lose those last keystrokes.
- Linux and Windows are untested.
