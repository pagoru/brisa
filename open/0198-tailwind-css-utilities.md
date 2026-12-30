---
id: "0198"
type: bug
status: in-progress
priority: p2
area: editor
summary: Color `@apply` classes and resolve custom Tailwind `@utility` classes to their file
assignee: "claude"
resolution: ""
created: 2026-12-30
---

## Description

In Tailwind stylesheets, a whole `@apply` line has one color. A class the project declares with `@utility` is treated as Tailwind's own: it has no file to open.

## Steps to reproduce

1. In a CSS file, write `@utility p-card { @apply p-5; }`.
2. Ctrl+click `p-card` in a `className`.

## Expected

Each class in `@apply` reads as a class, with variants and `--variables` in their own colors. Ctrl+click opens the `@utility`, hover shows it, completion names its file.

## Actual

One color for the line. "p-card comes from Tailwind, which has no file to open."

## Environment

- Brisa version / commit: bf85bff
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] `@apply` classes are colored apart from the at-rule.
- [ ] Custom utilities have go to definition, hover and a file name in completion.
- [ ] Docs updated.

## Notes

n/a
