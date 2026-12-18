# Language servers

Languages other than TypeScript get their problems, hover, completion, go to definition, usages and rename from a language server (LSP), one process per project and language. Today that is Rust, with rust-analyzer, and PHP.

## PHP

Files ending in `.php`, `.phtml`, `.inc`, `.module`, `.install`, `.theme`, `.profile` and `.engine` (`app/client/php/files.ts`) are colored by the grammar, also the HTML around the code. With a `composer.json`, Brisa also starts `intelephense` or else `phpactor`, whichever is installed, and lists the Composer scripts in the Tasks card, except the `pre-` and `post-` ones that Composer runs itself. Without either server nothing is reported and only the colors stay. What works depends on the server: renaming needs a paid Intelephense license.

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

Gaps: no automatic imports in completion, semantic colors, inlay hints, code actions or formatting.

## Adding a language

1. An entry in `app/client/lsp/servers.ts`: files, manifest, install hint, whether it is `optional`, options and valid names.
2. Its programs in `app/core/src/languages.rs`. Only those, or the path the user sets, can be started.
3. Its page in `app/client/languages/languages.ts`, and `languages.<id>.enabled` and `.path` in the [settings](languages.md).

## Code

| Path | Contents |
| --- | --- |
| `app/core/src/lsp.rs` | Runs the processes and frames their messages |
| `app/client/lsp/client.ts` | JSON-RPC: requests, answers, notifications |
| `app/client/lsp/convert.ts` | Between the protocol and Brisa: places, problems, hovers, renames |
| `app/client/lsp/session.ts` | One server of one project: open files, problems, progress |
| `app/client/lsp/editor.ts` | The CodeMirror side |
| `app/client/editor/symbolActions.ts` | Definition, usages and rename, shared with TypeScript |

Tests: `lsp/lsp.test.ts`, `lsp/session.test.ts` (against a made-up server), and in `lsp.rs`.
