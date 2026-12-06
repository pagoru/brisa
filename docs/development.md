# Development

## Requirements (macOS)

Rust 1.92 or newer, Deno 2, Xcode command line tools.

## Install (macOS)

```sh
deno task install-app
```

Builds a release `Brisa.app` into `~/Applications` and puts a `brisa` command in `~/.local/bin`. `brisa` opens the last project, `brisa .` or `brisa <folder>` opens a folder in a new window, `brisa --temp` a [temporary project](temp-projects.md).

Every `brisa` call checks `master` (giving up after 3 seconds when offline). If it moved, the command builds it in its own clone under `~/.cache/brisa`, reinstalls, then opens the new version. Your checkouts are not touched. `brisa --no-update` skips the check. If a build fails, the installed version opens, that version is not retried, and the log is in `~/.cache/brisa/update.log`.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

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
| `app/core/src/files.rs` | Folder listing, read/write, file watcher, workspace state |
| `app/core/src/git.rs` | Git status and branches |
| `app/core/src/tasks.rs` | Finds `package.json` and `deno.json` files |
| `app/core/src/terminal.rs` | Terminal sessions (`portable-pty`) |
| `app/core/src/temp.rs`, `app/client/temp.ts` | Temporary projects, see [temp-projects.md](temp-projects.md) |
| `app/core/types/` | TypeScript service, see [plan/types.md](plan/types.md) |
| `app/client/Workspace.tsx` | Cards and card shortcuts |
| `app/client/TitleBar.tsx`, `Dropdown.tsx` | Window header and its menus |
| `app/client/search.ts` | Ranking for Go to file |
| `app/client/glow.ts` | Project color |
| `app/client/project.ts` | Where new cards open |
| `app/client/tasks.ts` | Reads scripts and tasks, picks the package manager |
| `app/client/tabs.ts` | Tab menu: close several tabs |
| `app/client/cards/` | Project tree, editor, terminal |
| `app/client/editor/` | CodeMirror setup, theme, keymap, zoom, hover |
| `app/client/icons.tsx` | File and folder icons |
| `app/client/tokens.css` | All theme colors and the corner radius |
| `app/client/settings/`, `app/core/src/settings.rs` | Settings card, schema, `settings.json` |

## Behavior

- Each open project is a tab in the toolbar. Hidden tabs keep their terminals running. Tabs reopen on launch, except [temporary projects](temp-projects.md).
- The header and the project glow are described in [window.md](window.md).
- `.idea` folders are always hidden, in the tree and in Go to file.
- Layout, open files, cursor positions and expanded folders are saved in `<project>/.brisa/workspace.json`. The folder ignores itself in git.
- Files save on Cmd+S, on focus loss and after a short pause (see `files.autoSave` in [settings.md](settings.md)). A file changed on disk is reloaded if unedited, and never overwritten without asking.
- Terminals restart as new shells when a project reopens.
- The file tree shows an icon per file type and git colors: blue modified, green added, red untracked, olive ignored. Ignored dependency and build folders are tinted orange.
- The Tasks card lists `package.json` scripts and `deno.json` tasks of the project and its sub-projects. Clicking one opens a new terminal card that runs it with the installed tools (pinned versions are not applied yet).
- Right-click a tab to close it, the others, all, or the tabs on one side.
- Hovering code shows its type and JSDoc below, in editor colors. An import path shows the module's top comment.
- Typing `${` inside `"..."` or `'...'` in TypeScript or JavaScript turns the quotes into backticks. Cmd+Z brings the quotes back.

## Known gaps

- No creating, renaming or deleting files from the tree (use the terminal).
- No pinned toolchain, git UI or preview yet. See [plan/roadmap.md](plan/roadmap.md).
- Quitting within a second or two of typing can lose those last keystrokes.
- Linux and Windows are untested.
