# Development

## Requirements (macOS)

Rust 1.92+, Deno 2, Xcode command line tools.

Install: [install.md](install.md).

## Run

```sh
deno install && deno task tauri dev
```

First build is slow. UI reloads live, Rust restarts.

To try a checkout without live reload: `app/run-local.sh [folder | --temp]` (Linux, macOS). It builds what is checked out, uncommitted changes included, and runs it next to an installed Brisa, with the same settings. Nothing is installed.

- Type check and build the UI: `deno task build`
- Tests: `deno task test`, and `cargo test` in `app/core`
- App bundle: `deno task tauri build`

## Code layout

| Path | Contents |
| --- | --- |
| `app/core/src/files.rs` | Folder listing, read/write, file watcher, workspace state |
| `app/core/src/git/`, `app/client/git/` | Git: tree colors, title bar branches and the [Changes and Log cards](git.md) |
| `app/core/src/sync.rs`, `app/client/sync/` | [Settings sync](sync/README.md): git transport and merge |
| `app/core/src/projects.rs`, `app/client/NewProject.tsx` | [New project](new-project.md) and [add origin](git-origin.md) |
| `app/*/archive*` | [Archives](archives.md) |
| `app/*/http*` | [HTTP](http.md) |
| `app/core/src/stats.rs`, `plugins/brisa/stats/src/` | [Statistics card](statistics.md) |
| `app/core/src/usage.rs`, `app/client/usage/` | [System usage](system-usage.md) |
| `app/core/src/tasks.rs` | Finds `package.json`, `deno.json`, `Cargo.toml` and `composer.json` files |
| `app/core/src/issues/`, `plugins/brisa/issues/src/` | [Issues card](issues-card.md) |
| `app/core/src/registry*.rs`, `app/client/editor/registry.ts` | [Package completion](registry-completion.md) |
| `app/core/src/lsp.rs`, `app/client/lsp/` | [Language servers](language-servers.md) |
| `app/core/src/languages.rs`, `app/client/languages/` | [Settings > Languages](languages.md) |
| `app/core/src/toolchain/`, `app/client/toolchain.ts` | [Pinned versions](toolchain.md) |
| `app/core/src/terminal.rs` | Terminal sessions (`portable-pty`) |
| `app/client/jobs.ts` | [Running jobs](window.md#running-jobs) per project |
| `app/core/src/storage.rs`, `app/client/settings/storage.ts` | [Settings > Storage](storage.md) |
| `app/core/src/temp.rs`, `app/client/temp.ts` | Temporary projects, see [temp-projects.md](temp-projects.md) |
| `app/core/krv/`, `app/core/src/krv.rs` | [Deno KRV databases](database-krv-service.md), with [their tests](database-krv-service.md#tests) |
| `app/core/kv/` | [Deno KV databases](database-kv-service.md), with [their tests](database-kv-service.md#tests) |
| `app/core/types/` | TypeScript service, see [plan/types.md](plan/types.md) |
| `app/client/Workspace.tsx` | Cards and card shortcuts |
| `app/client/TitleBar.tsx`, `Dropdown.tsx` | Window header and its menus |
| `app/client/search.ts`, `app/client/find/` | [Search](search.md) |
| `app/client/glow.tsx` | Project colors and glow |
| `app/client/project.ts` | Where new cards open |
| `app/client/runs.ts` | Running tasks: process, console and state of each |
| `app/client/tasks.ts` | Reads scripts and tasks, picks the package manager |
| `app/client/tabs.ts`, `PanelTab.tsx` | Tab menu: close several tabs. Preview tabs |
| `plugins/brisa/` | The panels of Brisa, [as plugins](plugins/moving.md) |
| `app/client/cards/` | What several cards share |
| `app/client/editor/` | CodeMirror setup, theme, keymap, zoom, hover |
| `app/client/icons.tsx` | File and folder icons |
| `app/client/tokens.css` | All theme colors and the corner radius |
| `app/client/settings/`, `app/core/src/settings.rs` | Settings dialog, schema, `settings.json` |

## Behavior

- The header menu switches projects, lists history (pin, remove, missing marked), opens a folder or makes a temporary one. Background projects keep their terminals running.
- Header and glow: [window.md](window.md).
- `.idea` is always hidden. [Ignored files](files.md#ignored-files) are dimmed or hidden.
- Layout, open files, cursor positions and expanded folders are saved in `<project>/.brisa/workspace.json`. The folder ignores itself in git.
- Files save on Cmd+S, on focus loss and after a pause (see `files.autoSave` in [settings.md](settings.md)). A file changed on disk is reloaded if unedited, and never overwritten without asking.
- Closing terminals: [window.md](window.md#closing-terminals).
- Tree icons colored by type; git colors: blue modified, green added, red untracked, olive ignored. Shown ignored build folders are tinted orange.
- The Tasks card lists `package.json` scripts and `deno.json` tasks, sub-projects included. Click a name to see it in its file, elsewhere on the row to run it ([running-tasks.md](running-tasks.md)).
- Terminals and tasks use the [pinned versions](toolchain.md).
- A tree click opens a preview tab (italic) the next one replaces; double-click, click inside or edit to keep it. `editor.previewTabs` turns this off.
- Right-click a tab to close it, the others, all, or one side. In the tree it offers Rename (Shift+F6, typed in place) and Move to Trash. Tracked files are renamed with `git mv`; open tabs follow.
- Editor features: [editor.md](editor.md).
- Typing `${` inside `"..."` or `'...'` in TypeScript or JavaScript turns the quotes into backticks. Cmd+Z undoes.
- Typing `:` after an unquoted key in a JSON file (`.json`, `.jsonc`) wraps the key in double quotes: `name:` becomes `"name":`.

## Known gaps

- No creating files in the tree. Renaming leaves imports as they were.
- Git card gaps: [git.md](git.md). See [plan/roadmap.md](plan/roadmap.md).
- Quitting just after typing can lose the last keystrokes.
- Linux and Windows are untested.
