---
id: "0116"
type: feature
status: in-progress
priority: p2
area: editor
summary: Format each file type with its own formatter (Rust, PHP, Lua, Markdown, JSON, YAML, TOML, shell), not only with a pinned Prettier
assignee: "cout970"
resolution: ""
created: 2026-12-22
---

## Description

Reformat Code and format on save only know Prettier, and only when the project pins it in `brisa.json`. Rust, PHP, Lua, TOML and shell files can never be formatted. Markdown, JSON and YAML, which Prettier does format, cannot be either in a project without that pin, such as a PHP or Rust one.

## Steps to reproduce

n/a

## Expected

Each file type has a formatter, the first of these that applies:

| Files | Formatter |
| --- | --- |
| HTML, CSS, JavaScript, TypeScript, Vue, GraphQL | Prettier, as now |
| Markdown, JSON, YAML | Prettier: the pinned one, or else one that Brisa gets |
| Rust | rust-analyzer, which runs rustfmt; `rustfmt` when it is not running |
| PHP | The project's own tool if it has one (Laravel Pint, PHP-CS-Fixer), or else the language server |
| Lua | lua-language-server |
| TOML, shell | A tool that Brisa can install, such as Taplo and shfmt |

- The project's config files decide the style: `.prettierrc`, `rustfmt.toml`, `pint.json`, `.php-cs-fixer.php`, `.editorconfig`.
- Settings > Languages shows the formatter of each language, and can choose another or none.
- Format on save only formats by itself where the project chose a formatter, by a pin or a config file. Elsewhere it formats when asked, so opening someone's project and saving does not rewrite whole files.
- When nothing can format a file, the message names what is missing for that type and how to get it, instead of always naming Prettier.

## Actual

- `app/core/src/format.rs` runs the pinned Prettier, or returns `None`.
- `app/client/editor/format.ts` says "Prettier is not pinned for this project (…), or does not support this file type" for everything else.
- `app/client/lsp/` never asks for `textDocument/formatting`; docs/language-servers.md lists formatting as a gap.

## Environment

- Brisa version / commit: master 1260041
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.9, Node 26.15.0

## Acceptance criteria

- [ ] Every file type of the table formats with the shortcut, and on save under the rule above.
- [ ] A selection formats where the formatter knows ranges; elsewhere the message says it cannot.
- [ ] Undo takes one step, and the cursor and scroll stay in place.
- [ ] Text typed while the formatter runs is never lost.
- [ ] A syntax error is shown and leaves the file as it was.
- [ ] Projects with a pinned Prettier format as before.
- [ ] A tool that runs the project's own code (Pint, PHP-CS-Fixer, their config) does not run on save before the user allows it.
- [ ] Tests; docs/project-settings.md, languages.md, language-install.md, language-servers.md and settings-keys.md updated.

## Notes

- Tried on 2026-12-22 with a small file each: rust-analyzer, Intelephense (free) and lua-language-server all answer `textDocument/formatting` with edits. Intelephense and lua-language-server also format ranges; rust-analyzer does not offer it by default.
- `lsp/convert.ts` already turns the server's edits into changes, for renames.
- PHP may only exist in a container: see "PHP in Docker" in docs/languages.md.
- Can be split in pull requests: language servers, Prettier without a pin, new tools.
- Related: 0011, 0005, 0006, 0039, 0041.
