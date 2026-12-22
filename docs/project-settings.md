# Project settings and Prettier

Settings > This project > Project edits the open project's [`brisa.json`](toolchain.md) with controls instead of JSON. Clicking `brisa.json` in the Files tree opens this page; "Edit as JSON" here, or "Open as Text" in the tree menu, opens the raw file.

- **Background**: [the project's own colors](project-colors.md). Kept in your settings, not in `brisa.json`.
- **Prettier**: `printWidth`, `tabWidth`, `useTabs`, `semi`, `singleQuote`, `quoteProps`, `trailingComma`, `bracketSpacing`, `arrowParens`, `proseWrap`, `endOfLine`, in the `prettier` object.
- **Toolchain**: exact versions of Deno, Node, TypeScript and Prettier. Empty means the global one. New pins download at once.

Every change is a minimal edit: comments, unknown keys and the file's indentation stay. The controls turn off while the file is not valid JSON, so it is never overwritten. A missing file is created by the first change.

## Formatting

Format on save and Cmd+Option+L use the project's pinned Prettier (see [settings.md](settings.md)). It runs `prettier --stdin-filepath` in the project folder, so Prettier decides what applies:

- `.prettierrc*`, `prettier.config.*` and `.editorconfig` win over the `prettier` object, which only fills in what they leave unset (`--config-precedence prefer-file`).
- `.prettierignore` and `.gitignore` are respected: an ignored file comes back unchanged.

Code: `app/core/src/format.rs`, `app/client/settings/ProjectPanel.tsx`.
