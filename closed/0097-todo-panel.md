---
id: "0097"
type: feature
status: done
priority: p2
area: other
summary: "TODO panel: every TODO and FIXME comment of the project, found with each language's own comment syntax"
assignee: "claude"
resolution: "PR #343"
created: 2026-12-22
---

## Description

`// TODO` comments are easy to write and easy to forget. Wanted: Brisa finds them in every language, and a new card lists them.

A mock comes first; no app code until the user approves it. Mock: project files `todo-panel/`.

## Steps to reproduce

n/a

## Expected

**What counts**
- The word `TODO` or `FIXME` in capitals, as a whole word at the start of a comment line: `//TODO`, `// TODO: x`, `// TODO(ann): x`. Also `@todo` in doc comments.
- Only in comments, by the file's language: `//` and `/* */` (JS, TS, Rust, PHP, CSS block only, SCSS...), `#` (shell, YAML, TOML, Python, Dockerfile, .env, PHP), `--` (SQL, Lua, with `--[[ ]]`), `<!-- -->` (HTML, Markdown, Vue, Svelte). A "TODO" inside a string is not one.
- Following comment lines indented deeper than the word belong to it.

**Card**, opened from the rail and Search actions
- Grouped by file, like Problems: word, text, line. A click opens the file there. Arrows and Enter work too.
- Tabs All, TODO and FIXME with counts, a text filter, and a switch for the open file only.
- Unsaved text of open editors counts, so the list follows typing.
- In the editor, the comment from the word on gets its own color.

**Scan**: in the core, with the files that Find in Files reads (no ignored or binary files, 2 MB limit), again only for files that changed.

## Actual

Only Find in Files, which also matches strings and names.

## Environment

- Brisa version / commit: master 3601080
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The mock is approved and the card matches it.
- [x] Tests per comment syntax, with a TODO inside a string and a comment marker inside a string.
- [x] Typing never waits for the scan (see `docs/typing.md`).
- [x] Docs updated (`docs/todo.md`, `docs/rail.md`).

## Notes

The user approved the mock, with TODO and FIXME and no setting for the words.

2026-12-22: PR #343.
