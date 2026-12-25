# plugin.json

Brisa reads it without running the plugin, and shows from it what people see before they install.

| Key | What |
| --- | --- |
| `id` | Small letters, digits and `-`. The same as its folder in the repository, and never changes. Not the name of a plugin of Brisa, or of its settings such as `editor` |
| `name`, `about` | At most 30 and 80 characters |
| `version` | `1.2.3` |
| `brisa` | Version of the API: `"1"` |
| `icon` | A name of Brisa's icons, or an SVG in the plugin |
| `main` | The TypeScript file |
| `core` | The folder of the Rust crate |
| `requires` | Plugins it does not work without: `{ "editor": "1" }`. They install with it |
| `optional` | Plugins it uses when they are there |
| `permissions` | See [permissions.md](permissions.md) |
| `changes` | What it changes in others: panel, slot or hook, and a sentence for people |
| `start` | `"needed"` (default) or `"always"` |
| `on` | More reasons to start: `["language:php", "file:compose.yaml"]` |
| `panels`, `commands` | Known before it runs, as below |
| `themes` | Without code: see [theme.md](api/theme.md) |
| `systems` | `["mac", "linux", "windows"]`, when it does not work on all |

One of `main`, `core` or `themes` is needed.

## Panels and commands before the start

With these, the rail button and the command are there from the first moment, and the code runs at the first click.

```json
{
  "id": "bookmarks",
  "name": "Bookmarks",
  "version": "1.0.0",
  "brisa": "1",
  "about": "Mark lines and find them again",
  "main": "src/main.tsx",
  "panels": [{ "id": "bookmarks", "title": "Bookmarks", "icon": "star" }],
  "commands": [{ "id": "toggle", "title": "Toggle Bookmark", "keys": "F11" }],
  "on": ["editor"]
}
```

Without them, the plugin starts right after the window is drawn, to find out what it adds.

## The folder

```
bookmarks/
  plugin.json
  README.md         what it does, with pictures
  CHANGELOG.md      what is new: its first entry shows with an update
  OWNERS            in the repository: who looks after it
  src/main.tsx
  core/Cargo.toml   the Rust half
  core/src/lib.rs
  core.wasm         the Rust half, built: only in plugins from an address
```

## Mistakes

Settings > Plugins and Plugin Tools say what is wrong with it, and `node app/plugins.mjs check <id>` does in the repository.
