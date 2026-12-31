---
id: "0122"
type: feature
status: in-progress
priority: p1
area: editor
summary: Extract the selected expression to a variable, replacing its other uses if wanted
assignee: "cout970"
resolution: ""
created: 2026-12-23
---

## Description

Giving a name to an expression means cutting it, writing the declaration above and pasting the name back. WebStorm does it with one key.

## Steps to reproduce

n/a

## Expected

- With an expression selected, **Extract Variable** (WebStorm's Cmd+Option+V / Ctrl+Alt+V, and a key in the Eclipse keymap) declares it right above the statement and puts the name in its place.
- Without a selection, it offers the expressions around the cursor, from the smallest.
- When the same expression is there more than once in that scope, it asks: only this one, or all of them.
- The name is suggested from the expression and can be typed at once in all its places.
- Also in the menu of the editor.
- It writes what each language uses: `const` in JavaScript and TypeScript, `let` in Rust, `$name =` in PHP, `local` in Lua.

## Actual

n/a

## Acceptance criteria

- [ ] Works in JavaScript, TypeScript, JSX, Rust, PHP and Lua.
- [ ] The result still parses: an arrow function without braces gets them, and an expression inside JSX is declared outside it.
- [ ] A name already taken in the scope is not suggested.
- [ ] A selection that is not a whole expression says so and changes nothing.
- [ ] Undo takes one step. The indentation and line endings of the file stay.
- [ ] Tests for each language, and `docs/symbols.md` and `docs/shortcuts.md` updated.

## Notes

- TypeScript's language service has this refactoring (`getApplicableRefactors`, `getEditsForRefactor`), and rust-analyzer offers it as a code action. To check: whether the PHP and Lua servers do. If not, the editor's own syntax tree may be enough.
- Can be split in PRs by language. Extracting a function is not part of this.
