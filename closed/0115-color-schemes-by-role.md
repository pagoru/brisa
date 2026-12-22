---
id: "0115"
type: feature
status: done
priority: p2
area: editor
summary: Color schemes tell names apart by role (parameter, local, static, constant, class, interface, enum, trait, primitive...) and can underline
assignee: "cout970"
resolution: "PR #360"
created: 2026-12-22
---

## Description

A color scheme should give each name the color and style of its role, as IntelliJ does. Someone porting their IntelliJ scheme finds the colors imported, but much of the code still in the default text color. 0017 added the schemes; this completes their kinds.

## Steps to reproduce

n/a

## Expected

**Kinds.** A scheme can set each of these, for all languages or for one:

- Variables: local, parameter, global, static field, instance field, constant. Reassigned locals and parameters if the language tells.
- Types: class, abstract class, interface, trait, enum, enum member, type alias, type parameter, primitive, namespace or module.
- Functions: declaration, call, method, static method.

**Styles.** `underline` beside `bold` and `italic`, freely combined.

**Fallback.** A kind left out takes a more general one (trait → interface → className; static field → property), then today's look. Existing schemes do not change.

**Import.** `.icls` files fill the new kinds and underlines.

## Actual

- `EXTRAS` in `scheme.ts` has only `className`, `variable`, `parameter` and `constant` for this. Interfaces, enums, traits and aliases all share `className`; primitives are `keyword`.
- `Token` has only `color`, `bold` and `italic`. `icls.ts` ignores `EFFECT_TYPE`.
- JS/TS: `core/types/colors.ts` puts class, interface, alias, enum and module in one `TYPES`, enum members in `staticProperty`, and has no constant. Statics are always italic and have no color of their own.
- PHP, Rust and Lua are colored by grammar only: `lsp/session.ts` does not ask for semantic tokens, so a parameter is not told from a local where it is used.
- Files imported before the finer kinds existed lack them, and nothing says to import again.

## Environment

- Brisa version / commit: master a63771c
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.9, Node 26.15.0

## Acceptance criteria

- [ ] The kinds and `underline` work in `tokens` and `languages`, with mistakes reported by line.
- [ ] JS/TS: each kind that exists in the language is told apart, at declarations and uses.
- [ ] PHP, Rust and Lua use the server's semantic tokens (`textDocument/semanticTokens`) when it offers them, and the grammar otherwise.
- [ ] Importing an `.icls` with `INTERFACE_NAME_ATTRIBUTES`, `ENUM_NAME_ATTRIBUTES`, `DEFAULT_STATIC_FIELD`, `KOTLIN_TRAIT` and an underline keeps them all.
- [ ] With no scheme, and with each bundled one, code looks as before.
- [ ] Typing in a big file is not slower.
- [ ] The sample in Settings shows the new kinds.
- [ ] Tests; docs/color-schemes.md and docs/language-servers.md updated.

## Notes

- Code: `app/client/schemes/{scheme,icls}.ts`, `app/client/editor/{syntax,typeColors,jsTokens,language}.ts`, `app/core/types/colors.ts`, `app/client/lsp/`.
- IntelliJ's `EFFECT_TYPE` 1 is an underline, to our knowledge drawn only with an `EFFECT_COLOR`: check before importing it. Waves and boxes stay out.
- Check which semantic tokens Intelephense, phpactor, rust-analyzer and lua-language-server offer.
- Can be split in pull requests: format and import, JS/TS, language servers.
- Related: 0017, 0005, 0006, 0039.
