---
id: "0123"
type: feature
status: open
priority: p2
area: editor
summary: Search everywhere also finds classes, functions and other symbols by name
assignee: ""
resolution: ""
created: 2026-12-23
---

## Description

Search everywhere finds files, actions and text. Looking for a function by its name gives every line that uses it, so its declaration has to be picked out of the list.

## Steps to reproduce

n/a

## Expected

- A **Symbols** tab in Search everywhere lists the classes, interfaces, traits, enums, functions, methods and constants of the project whose name fits what was typed.
- Each row has the icon of its kind, the name, what contains it (class or module) and the file. Enter opens the declaration.
- Names are fuzzy, as with files: `gUs` finds `getUserSession`.
- The **All** tab shows a few symbols, after the files.
- It has an action, and a key in both keymaps.

## Actual

n/a

## Acceptance criteria

- [ ] Works in TypeScript and JavaScript, and in Rust, PHP and Lua with their language server running.
- [ ] Without a server, or while one still indexes, it says so instead of showing nothing.
- [ ] Only the project's own code: dependencies and ignored files are left out.
- [ ] Respects the folder limit of the search.
- [ ] Results come as you type, without slowing it, and an old answer never replaces a newer one.
- [ ] Tests, and `docs/search.md` and `docs/shortcuts.md` updated.

## Notes

- Code: `app/client/find/SearchEverywhere.tsx`, `everywhere.ts`, `app/client/search.ts` (name ranking).
- Sources: `getNavigateToItems` in the TypeScript service, `workspace/symbol` in the language servers.
