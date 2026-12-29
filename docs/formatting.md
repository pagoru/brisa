# Formatting

Reformat Code (⌥⌘L) formats the selection, or else the file. With `editor.formatOnSave`, ⌘S formats the file first, where the project chose how. Each file gets the first formatter that applies:

| Files | Formatter | On save when | Selection |
| --- | --- | --- | --- |
| Any that the Prettier [pinned](toolchain.md) in `brisa.json` knows, also through its plugins | That Prettier | Always | JavaScript, TypeScript, JSON, GraphQL and Vue |
| HTML, CSS, JavaScript, TypeScript, Vue, GraphQL | None without a pinned Prettier | | |
| Markdown, JSON, YAML | Brisa's own Prettier | There is a Prettier config that runs no code | JSON |
| Rust | `rustfmt` | There is a `rustfmt.toml` or `.rustfmt.toml` | No |
| PHP | The [language server](language-servers.md) | Never | Intelephense |
| Python | [Ruff or Black](python.md#formatting) | The project configures one of them | No |
| Lua | lua-language-server | An `.editorconfig` has a section about Lua | Yes |

A [plugin](plugins/api/languages.md) that formats a language comes before all of these, for whole files.

Other files, such as TOML and shell scripts, have none yet. When nothing can format a file, Reformat Code says what is missing for that type. Saving stays quiet about it. A failure, such as a syntax error, shows above the editor and leaves the text as it was.

## Turned off

Each formatter goes with its plugin in [Settings > Plugins](plugins/turning-off.md): `prettier`, `rust`, `php`, `lua` and `python`. With Prettier off, the languages keep theirs, and the other way around. Reformat Code asks to turn on the plugin when none that is on formats the file.

## Good to know

- **Brisa's own Prettier** downloads the first time you ask for it, into the cache of the [toolchain](toolchain.md). It runs with the project's Node or Deno, or the one Brisa finds. Saving never downloads it.
- **Configs that run code**: `prettier.config.js`, shared packages and `plugins` run code of the project. With Brisa's own Prettier they are used when you ask, never on save. A pinned Prettier uses them in both.
- **Prettier options**: see [project-settings.md](project-settings.md#formatting).
- **Rust** gets the edition of the closest `Cargo.toml`. rust-analyzer does not have to run. rustfmt never downloads a toolchain here.
- **PHP** with a `pint.json` or `.php-cs-fixer.php` is refused: Brisa cannot run those tools yet, and the server's style would be another.
- **PHP and Lua** need their server running. It has ten seconds to answer.
- Undo takes the formatting back in one step. If you type while it runs, your text stays and nothing is formatted.

## Code

| Path | Contents |
| --- | --- |
| `app/core/src/format/mod.rs` | Which formatter a file gets |
| `app/core/src/format/prettier.rs`, `rust.rs` | Running Prettier and rustfmt |
| `app/client/editor/formatters.ts`, `format.ts` | Asks the core and puts the result in the editor |
| `app/client/plugins/format.ts` | Which plugins may format a file, and theirs before Brisa's |
| `app/client/lsp/format.ts` | Formatting with a language server |

`cargo test real_formatters -- --ignored` runs the real rustfmt and Prettier. The first run downloads Prettier.
