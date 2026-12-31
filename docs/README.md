# Docs index

Start here. Every doc in the project lives under `/docs` and is linked from an index.

| Doc | What it covers |
| --- | --- |
| [info.md](info.md) | Project overview |
| [license.md](license.md) | Licenses of the app, docs, logo and plugins |
| [install.md](install.md) | Install the app, the `brisa` command and updates |
| [app-links.md](app-links.md) | `brisa://update?commit=` links that install a commit |
| [mac-permissions.md](mac-permissions.md) | How macOS permissions survive updates |
| [releases.md](releases.md) | GitHub releases, installers for macOS, Linux, Windows |
| [development.md](development.md) | Run the app, code layout, behavior, known gaps |
| [interface-style.md](interface-style.md) | What cards, dialogs and menus share: text colors, checkboxes, menus, forms |
| [scrollbars.md](scrollbars.md) | Scrollbars on Linux, and why the web view's own ones show through menus |
| [window.md](window.md) | Title bar, project glow, corners |
| [project-colors.md](project-colors.md) | A project's own background colors, and how they sync |
| [window-state.md](window-state.md) | Window screen, size and position remembered |
| [window-corners.md](window-corners.md) | Rounded window corners per OS |
| [window-border.md](window-border.md) | The 1 px line around the window, in the color of the glow |
| [glass.md](glass.md) | The glass look of Settings and dialogs |
| [narrow-cards.md](narrow-cards.md) | What gives way when a card or the window is narrow |
| [rail.md](rail.md) | Rail of card buttons, and its Settings page: side, hide, order, spaces |
| [project-cards.md](project-cards.md) | Hash color on project menu cards |
| [card-tabs.md](card-tabs.md) | How the open tab of a card stays in sight, and what closing the last file shows |
| [editor.md](editor.md) | Color highlighting, completion and hover popups |
| [ai-completion.md](ai-completion.md) | Inline completion with a local Ollama model |
| [registry-completion.md](registry-completion.md) | Ctrl+Space finds @std, JSR and npm packages, previews them, adds the import and the config entry |
| [import-paths.md](import-paths.md) | Inside an import's quotes: relative paths, deno.json and tsconfig aliases, package names and the subpaths of a library complete |
| [paste-import.md](paste-import.md) | A copied name that is exported brings its import when pasted in another file |
| [completion-ignored.md](completion-ignored.md) | Completion leaves out files git ignores, and the setting |
| [missing-library.md](missing-library.md) | Ctrl+Space on an import whose library is not installed: finds it, installs it |
| [registry-cache.md](registry-cache.md) | Package search: cancel, timeouts, saved cache |
| [class-names.md](class-names.md) | Class name completion in `className`: Tailwind and project stylesheets |
| [tailwind.md](tailwind.md) | Tailwind `@apply` and `@utility` in stylesheets |
| [html-strings.md](html-strings.md) | HTML inside strings: colors, completion, closing tags, what counts as HTML |
| [change-markers.md](change-markers.md) | Green/blue/gray change markers in the editor gutter: point at one to see the change, rollback |
| [deprecated.md](deprecated.md) | Strikethrough on `@deprecated` names |
| [floating-promises.md](floating-promises.md) | Warnings for ignored Promises and needless await |
| [try-without-catch.md](try-without-catch.md) | Warning for a `try` with no `catch`, and its quick fix |
| [unused-exports.md](unused-exports.md) | Gray and warning for unused exports and names |
| [duplicated-code.md](duplicated-code.md) | Warning for code written twice |
| [editor-typing.md](editor-typing.md) | What runs per key press, the 0066 fixes and the typing timing log |
| [go-to-line.md](go-to-line.md) | Go to Line card: what it takes and how it closes |
| [editor-popups.md](editor-popups.md) | Hover, error/warning tooltips and signature help card style |
| [typing.md](typing.md) | Pause background work while typing, request priorities |
| [threads.md](threads.md) | Which thread or process runs what, rules for commands |
| [terminal-output.md](terminal-output.md) | How task output reaches the window without slowing typing, terminal menu |
| [typing-open-files.md](typing-open-files.md) | Why keys showed late with many files open, and the rules against it |
| [running-tasks.md](running-tasks.md) | Tasks that outlive their tab: stop, rerun, consoles, how they end |
| [background-tasks.md](background-tasks.md) | Rail button, ring and list for what runs in the background |
| [problems.md](problems.md) | Errors and warnings: red files, counts, Problems card |
| [todo.md](todo.md) | TODO and FIXME comments: what counts, the card, colors |
| [problems-cache.md](problems-cache.md) | Saved problems so a project opens with them at once |
| [editor-indent.md](editor-indent.md) | Indent guides, paste reindent, move statement |
| [env-files.md](env-files.md) | Hidden values in .env files |
| [language-servers.md](language-servers.md) | Rust, PHP, Lua and Python through language servers, and how to add a language |
| [php-arrays.md](php-arrays.md) | PHP array keys, value types, string suggestions and Go to Definition |
| [python.md](python.md) | Python: server, virtual environment, tasks and formatting |
| [languages.md](languages.md) | Settings > Languages: what is installed, and options |
| [github-account.md](github-account.md) | Settings > GitHub: sign in and out with the `gh` command |
| [project-templates.md](project-templates.md) | Starter templates per language in New Project |
| [language-install.md](language-install.md) | One-click install of language tools into Brisa's cache, and how a new language joins |
| [symbols.md](symbols.md) | Go to definition, find usages, rename |
| [usages-cache.md](usages-cache.md) | Background index and remembered answers for Find Usages |
| [trust.md](trust.md) | "Trust this project?": when Git waits for an answer, and what it covers |
| [recovery.md](recovery.md) | Edits kept in memory, when files are written, and what a crash leaves |
| [file-speed.md](file-speed.md) | Why opening and saving a file does not wait for git, with measurements |
| [interface-speed.md](interface-speed.md) | What keeps the start and long lists fast, with measurements |
| [redraws.md](redraws.md) | Why the glow moves in steps, what smooth spinners cost, with measurements |
| [files.md](files.md) | Project card: ignored files, the opened file, moving files |
| [files-filter.md](files-filter.md) | Project card: showing only the filtered folder |
| [file-clipboard.md](file-clipboard.md) | Copy, cut, paste and drop files with the OS |
| [markdown.md](markdown.md) | Markdown files: editor, split and preview |
| [http.md](http.md) | Run requests from `.http` files, responses and history |
| [http-requests.md](http-requests.md) | HTTP Requests card: a form over the `.http` files, and the environments table |
| [archives.md](archives.md) | Browse and preview zip and tar archives |
| [archives-editing.md](archives-editing.md) | Edit a zip like a project: undo, save, save as copy |
| [search.md](search.md) | Search everywhere, find in file and project |
| [replace-in-files.md](replace-in-files.md) | Replace text in the whole project, with a preview; file masks |
| [database.md](database.md) | Database card: connections, SSH tunnels, tables and changing rows |
| [database-krv.md](database-krv.md) | Deno KRV: tables drawn as a diagram, migrations, rows, calls, copies, backups |
| [database-krv-service.md](database-krv-service.md) | Its Deno process: permissions, files, how a change is applied |
| [database-kv.md](database-kv.md) | Deno KV: entries by their keys, calls, copies, backups, remote databases |
| [database-kv-service.md](database-kv-service.md) | Its Deno process: files, how entries that lead to others are found, locks |
| [database-sqlite.md](database-sqlite.md) | SQLite files: tables drawn as a diagram, migrations in SQL, rows, queries, copies, backups |
| [database-sqlite-code.md](database-sqlite-code.md) | How it works: what the project's SQL may do, how a change is applied, where files are |
| [database-mysql.md](database-mysql.md) | MySQL and MariaDB: tables drawn as a diagram, migrations in SQL, rows, queries, copies, backups, the server |
| [database-mysql-code.md](database-mysql-code.md) | How it works: reading the tables, applying a change, backups, tests |
| [database-queries.md](database-queries.md) | Saved queries, what runs, selecting cells and copying them as CSV, TSV, JSON or SQL |
| [s3.md](s3.md) | S3 Buckets: files, folder sync and settings of buckets in S3, R2, MinIO and others |
| [s3-connections.md](s3-connections.md) | S3 connections in every project, synced between computers, and their keys |
| [s3-server.md](s3-server.md) | Managing a MinIO or RustFS server: users, access keys and permissions in plain words |
| [s3-code.md](s3-code.md) | How the S3 panel works: requests, copies, transfers, tests |
| [secrets.md](secrets.md) | Where passwords are saved: keychain or encrypted file |
| [docker.md](docker.md) | Docker card: Compose services, start, stop and logs |
| [workflows.md](workflows.md) | Run a GitHub workflow on this computer |
| [workflow-controls.md](workflow-controls.md) | Rerun, stop and clear workflow runs |
| [toolchain.md](toolchain.md) | Pinned Deno, Node, TypeScript and Prettier versions |
| [formatting.md](formatting.md) | Which formatter each file type gets, on save and when asked |
| [project-settings.md](project-settings.md) | Settings > Project card, Prettier options and ignore files |
| [preview.md](preview.md) | Web Preview card: design, devtools, dev server detection |
| [preview-chrome.md](preview-chrome.md) | Web Preview: how Chrome draws it, and its limits |
| [preview-devtools.md](preview-devtools.md) | Devtools in the Web Preview: fixes for the system web view, how to test |
| [preview-frames.md](preview-frames.md) | Web Preview: frame rate, sharpness, pauses and size changes |
| [preview-parts.md](preview-parts.md) | Web Preview: only the part of the page that changed is taken in full quality |
| [preview-off.md](preview-off.md) | Turning the Web Preview off, everywhere or per project |
| [preview-window.md](preview-window.md) | Setting to open the Web Preview in its own window |
| [preview-worker.md](preview-worker.md) | Preview frames decoded in a worker (on by default) |
| [preview-links.md](preview-links.md) | Web Preview: link hover bubble and click behavior |
| [preview-ports.md](preview-ports.md) | Web Preview: servers found from listening ports |
| [preview-storage.md](preview-storage.md) | Preview cookies and localStorage across quits, ports and kills |
| [views.md](views.md) | Saved card layouts, for one project or all |
| [views-speed.md](views-speed.md) | What keeps a view switch fast, and how to measure it |
| [system-usage.md](system-usage.md) | CPU, GPU, memory and disk: header, rail, card, and how it is measured |
| [system-usage-details.md](system-usage-details.md) | An open row of System Usage: the parts of Brisa, charts, slow answers, facts |
| [statistics.md](statistics.md) | Statistics card: lines by format and growth |
| [git.md](git.md) | The Changes and Log cards: commit, log, branches, safety rules |
| [git-diff-colors.md](git-diff-colors.md) | How a diff gets the colors of the Editor card |
| [git-origin.md](git-origin.md) | Add origin from GitHub, init git, create a repository |
| [git-history.md](git-history.md) | Fetch, pull, push, rebase, reset, conflicts |
| [git-merge-view.md](git-merge-view.md) | Three-column merge view for conflicted files |
| [chat.md](chat.md) | Encrypted chat between people who use Brisa: inviting, days, limits, turning it off |
| [chat-protocol.md](chat-protocol.md) | How the chat is sealed and carried by a GitHub repository, and what GitHub sees |
| [chat-computers.md](chat-computers.md) | The same chats on every computer of a GitHub account, with a number to confirm or with a file |
| [discord.md](discord.md) | Discord Rich Presence: what shows, settings, creating the Discord app |
| [logo.md](logo.md) | The logo, its files and app icons |
| [shortcuts.md](shortcuts.md) | Keyboard shortcuts |
| [editor-width-line.md](editor-width-line.md) | The vertical line at Prettier's `printWidth`, and how it is found |
| [editor-word-delete.md](editor-word-delete.md) | Word delete chunks |
| [editor-comments.md](editor-comments.md) | Commenting and uncommenting lines, and `{/* */}` in JSX |
| [editor-generics.md](editor-generics.md) | Generics in React files, the patched JavaScript grammar |
| [editor-split.md](editor-split.md) | Split / Unsplit in the tab menu: the same file in two editors side by side |
| [new-project.md](new-project.md) | New Project: from a folder or by cloning from GitHub |
| [temp-projects.md](temp-projects.md) | Throwaway projects: the Temporary option of New Project, Save as Project |
| [color-schemes.md](color-schemes.md) | Colors of the code: choosing, writing and importing schemes |
| [settings.md](settings.md) | User settings, `settings.json`, precedence, order of the lists |
| [settings-versions.md](settings-versions.md) | The version of settings files, migrations, and older and newer builds sharing a file |
| [storage.md](storage.md) | Settings > Storage: size of each cache and download, where it is, clearing it |
| [settings-keys.md](settings-keys.md) | Every key of `settings.json` and its values |
| [sync/](sync/README.md) | Settings sync between computers |
| [agents.md](agents.md) | Brisa is built only by agents: rules they follow, issues first |
| [issues.md](issues.md) | The `issues` branch: file bugs and features for agents |
| [issues-card.md](issues-card.md) | Issues card: the `issues` branch and GitHub issues inside Brisa |
| [issues-images.md](issues-images.md) | Pictures in issues: add, paste, drop, where they are stored |
| [docs-guidelines.md](docs-guidelines.md) | Rules for writing and organizing docs |
| [vision/](vision/README.md) | Goals, features, look and feel, platforms |
| [plugins/](plugins/README.md) | Plugins in TypeScript and Rust, the whole API, publishing, and a lighter Brisa |
| [plan/](plan/README.md) | Decisions, open questions, stack, editor, project config, git, roadmap, names |

## Adding a folder

When a topic needs several docs, create a subfolder (for example `docs/architecture/`) with its own `README.md` index, and link that index from the table above.
