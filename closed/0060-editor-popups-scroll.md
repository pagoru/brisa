---
id: "0060"
type: bug
status: done
priority: p2
area: editor
summary: Hover, error/warning and completion popups must cap their height to the free space and scroll
assignee: "claude"
resolution: "PR #305"
created: 2026-12-19
---

## Description

When a hover card has long content (stacked warnings, ignored-promise note, long docs with a Deprecated box), the popup is cut off at the bottom of the window with no way to reach the rest.

## Steps to reproduce

1. Hover a deprecated, async function call that also has an error and a floating-promise warning, with long JSDoc.

## Expected

The popup never exceeds the free space; its content scrolls with the wheel (thin styled scrollbar) and stays open while the pointer is over it.

## Actual

The content is clipped (the tooltip is `overflow: hidden`).

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Hover/error/warning card scrolls when taller than the space.
- [ ] Signature help and the completion dialog also fit the window height.
- [ ] Docs updated (docs/editor-popups.md).

## Notes

Code: editor/theme.ts, editor/completionPanel.ts.
