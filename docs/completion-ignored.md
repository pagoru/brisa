# Ignored files in completion

Completion leaves out what git ignores: `.gitignore` files, `.git/info/exclude` and global excludes, the same rule as the [Project card](files.md#ignored-files). **Settings > Editor > Suggest ignored files** (`editor.suggestIgnored`, off) offers it again.

| List | Left out |
|---|---|
| [Paths in imports](import-paths.md) | Ignored files and folders |
| Names to import (Ctrl+Space) | Names exported by ignored files |
| [Class names](class-names.md) | Classes of ignored stylesheets |

Always offered:

- Installed packages, and the entry file of a package or import alias, even when it is an ignored build of the same repository.
- Tracked files, also in an ignored folder.
- What is in an ignored folder whose path you typed yourself (`./generated/`).
- Names a file already imports, and classes of stylesheets it imports.
- Everything, outside a git repository or when the project is an ignored folder itself.

A changed `.gitignore` counts at once for paths, and with the next rescan of the project (up to 45 s) for names and classes. Language servers (PHP, Rust, Lua) decide their own lists.

## Code

Paths: `listed` in `app/client/editor/specifiers.ts`, asking `git_ignored_in` (`app/core/src/git/mod.rs`). Names and classes: `Ignored` in `app/core/types/ignored.ts`, used by `main.ts` and `classes.ts`. Ignored files are also kept out of the program that finds names to import, since TypeScript may otherwise offer a name only through an ignored file that re-exports it.
