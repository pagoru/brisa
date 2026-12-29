# Language servers

Languages other than TypeScript get their problems, hover, completion, go to definition, usages and rename from a language server (LSP), one process per project and language. Today that is Rust, with rust-analyzer, PHP, Lua and [Python](python.md).

## PHP

Brisa colors PHP and the surrounding HTML in `.php`, `.phtml`, `.inc`, `.module`, `.install`, `.theme`, `.profile` and `.engine` files. It also [completes array keys and follows them to their definitions](php-arrays.md). Both features work without Composer or a language server.

With a `composer.json`, Brisa starts Intelephense or, if unavailable, phpactor. The server adds diagnostics and other language features. Renaming needs a paid Intelephense license. The server also [formats](formatting.md) PHP and Lua files. The Tasks card lists Composer scripts except the `pre-` and `post-` scripts that Composer runs itself.

```sh
npm install -g intelephense
```

## Rust

Brisa starts `rust-analyzer` when the project has a `Cargo.toml`, also in a subfolder or added later. It looks in the `PATH`, `~/.cargo/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. Install it with:

```sh
rustup component add rust-analyzer
```

- The keys and popups are the ones of [symbols](symbols.md) and the [editor](editor.md).
- Problems show in the editor and the [Problems card](problems.md). Those of `cargo check` follow a save.
- Indexing and checking show in [background tasks](background-tasks.md). Until the index is ready, answers may be empty.
- The Tasks card lists `cargo build` and `cargo test` for each `Cargo.toml`, and `cargo run` for packages with a program.
- Renaming a module is refused, because its file would have to be renamed too.

Without rust-analyzer, or if it stops, a failed background task says why and how to install it, and offers to retry. Everything else keeps working.

The servers stop when the project closes: they are asked to end, and killed after two seconds.

Gaps: no automatic imports in completion, inlay hints or code actions. rustfmt [formats](formatting.md) the code.

The server also says what each name is, for [color schemes](color-schemes.md) that tell them apart, in the languages whose server offers semantic tokens: rust-analyzer and lua-language-server do, the free Intelephense does not.

## Lua

`.lua` files have syntax colors and an icon. With a `.luarc.json`, `.luarc.jsonc`, `main.lua` or `conf.lua` in the project, Brisa starts `lua-language-server` for problems, hover, completion, definitions, usages and rename.

```sh
brew install lua-language-server
```

Settings > Languages [installs it](language-install.md) with one click. Gaps: no Tasks entries or run support.

## Adding a language

1. An entry in `app/client/lsp/servers.ts`: files, manifest, install hint, whether it is `optional`, options, valid names and, if it formats, which problems are syntax errors (`isSyntax`).
2. Its programs in `app/core/src/languages.rs`. Only those, or the path the user sets, can be started.
3. Its page in `app/client/languages/languages.ts`, and `languages.<id>.enabled` and `.path` in the [settings](languages.md).
4. Its one-click install, as in [language-install.md](language-install.md).

## Code

| Path | Contents |
| --- | --- |
| `app/core/src/lsp.rs` | Runs the processes and frames their messages |
| `app/client/lsp/client.ts` | JSON-RPC: requests, answers, notifications |
| `app/client/lsp/convert.ts` | Between the protocol and Brisa: places, problems, hovers, renames |
| `app/client/lsp/tokens.ts` | Semantic tokens as the kinds of a color scheme |
| `app/client/lsp/session.ts` | One server of one project: open files, problems, progress |
| `app/client/lsp/format.ts` | [Formatting](formatting.md) with a server |
| `app/client/lsp/editor.ts` | The CodeMirror side |
| `app/client/editor/symbolActions.ts` | Definition, usages and rename, shared with TypeScript |

Tests: `lsp/lsp.test.ts`, `lsp/session.test.ts` (against a made-up server), and in `lsp.rs`.

A new language also needs a starter template: see [project-templates.md](project-templates.md).
