# Project settings and Prettier

Settings > Project edits the open project's [`brisa.json`](toolchain.md) with controls instead of JSON.

- **Toolchain**: exact versions of Deno, Node, TypeScript and Prettier. Empty means the global one. New pins download at once.
- **Prettier**: `printWidth`, `tabWidth`, `useTabs`, `semi`, `singleQuote`, `quoteProps`, `trailingComma`, `bracketSpacing`, `arrowParens`, `proseWrap`, `endOfLine`, in the `prettier` object.

Every change is a minimal edit: comments, unknown keys and the file's indentation stay. The controls turn off while the file is not valid JSON, so it is never overwritten. A missing file is created by the first change.

## Formatting

Cmd+Option+L formats the open file with the project's pinned Prettier (pin it first). It runs `prettier --stdin-filepath` in the project folder, so Prettier decides what applies:

- `.prettierrc*`, `prettier.config.*` and `.editorconfig` win over the `prettier` object, which only fills in what they leave unset.
- `.prettierignore` and `.gitignore` are respected: an ignored file comes back unchanged.
- A file type Prettier cannot parse shows its message.

Code: `app/core/src/prettier.rs`, `app/client/settings/ProjectPanel.tsx`.
