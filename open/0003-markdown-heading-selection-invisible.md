---
id: "0003"
type: bug
status: in-progress
priority: p2
area: editor
summary: Selection is invisible on Markdown headings
assignee: "cout970"
resolution: ""
created: 2026-12-17
---

## Description

Selecting text inside a Markdown heading line (`# Title`) shows no selection background, so you cannot see what is selected.

## Steps to reproduce

1. Open a .md file with a heading.
2. Select part or all of the heading text with mouse or Shift+arrows.

## Expected

The selection background shows as on any other line, in every theme.

## Actual

Nothing is highlighted on the heading.

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Selection is visible on headings h1-h6 in darcula, dark and light.
- [ ] Docs updated if relevant.

## Notes

Probably the heading style's background or z-order covers CodeMirror's selection layer. Code: app/client/editor/syntax.ts, theme.
