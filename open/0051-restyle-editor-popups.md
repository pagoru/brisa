---
id: "0051"
type: feature
status: in-progress
priority: p2
area: editor
summary: Restyle hover docs, error/warning tooltips, signature help and completion rows to one Islands card design
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

The package completion popup (0048) has a new card look: icon header, meta line, chips, highlighted signature, parsed docs, footer hints. Apply the same look to hover docs, diagnostic tooltips (error, warning, quick fixes), signature help and the completion list's local/installed rows. Render JSDoc/TSDoc, Markdown, rustdoc and phpdoc with params, returns, deprecated and examples. Mock approved by the user: https://claude.ai/artifact/PrUKCRUUhF91FFzt2K5VWL

## Steps to reproduce

n/a

## Expected

All editor popups share one card style, follow the color scheme, keep good contrast, and stay cheap on Linux WebKitGTK.

## Actual

Popups use the older, plain CodeMirror look.

## Environment

- Brisa version / commit: master 39286a1
- OS and version: all
- Deno / Node versions: pinned by brisa.json

## Acceptance criteria

- [ ] Hover docs, error/warning tooltips, signature help share the card style.
- [ ] Quick fixes listed with shortcuts in diagnostic tooltips.
- [ ] Docs parsed per language; code blocks highlighted with the scheme.
- [ ] Docs updated.

## Notes

Related: 0048 (owns completion footer and search), 0049.
