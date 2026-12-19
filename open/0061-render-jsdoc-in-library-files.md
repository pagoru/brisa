---
id: "0061"
type: feature
status: in-progress
priority: p2
area: editor
summary: Render JSDoc blocks as formatted docs in library files, with the raw comment revealed under the cursor
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Library and std files (e.g. `@std/dotenv`) carry long `/** ... */` blocks that are hard to read as raw text. Show each block as the same formatted card as the hover docs (Markdown headings, tables, highlighted code, `{@link}` links, Example/Parameters/Returns/Deprecated sections), in place of the comment, right above the declaration.

## Steps to reproduce

n/a

## Expected

- The block is replaced by a rendered card; the cursor entering the comment (arrow keys, click on the card) shows the raw text so it can be edited.
- A setting chooses: Off, Libraries only (default), All files.
- Markdown tables and lists render in hover docs too.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] JSDoc blocks render in TS/JS files per the setting.
- [ ] Raw text is revealed when the selection touches the block.
- [ ] Docs updated (docs/editor-popups.md).

## Notes

Example: the `load` docs of @std/dotenv. Reuses editor/hover.ts.
