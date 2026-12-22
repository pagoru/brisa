---
id: "0082"
type: bug
status: done
priority: p2
area: settings
summary: The "Problems in settings.json" box fills the whole height of Settings > Languages
assignee: "claude"
resolution: "PR #329"
created: 2026-12-22
---

## Description

The red box at the top of Settings takes the height of the whole page on Languages, so the page itself is pushed out of view.

## Steps to reproduce

1. Put an unknown key in `settings.json`, such as `"preview.nope": true`.
2. Open Settings > Languages, or search Settings for "php".

## Expected

The box is as tall as its text, as on the other pages.

## Actual

It is as tall as the page.

## Environment

- Brisa version / commit: master 41b245d
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The box is as tall as its text on every Settings page, in searches and in a narrow window.
- [x] A test fails when Settings or a dialog reuses a class that fills a card without its own height.
- [x] Docs updated.

## Notes

Cause: the Problems card and the box share the class `.problems`, which has `height: 100%`. It only applies where the parent has a set height, which is Languages alone.
