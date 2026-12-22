---
id: "0074"
type: feature
status: done
priority: p2
area: preview
summary: Setting to open the Web Preview in its own window, so its frames never load the main window
assignee: "claude"
resolution: "PR #320"
created: 2026-12-21
---

## Description

With React projects the Web Preview card (headless Chrome frames drawn on a canvas) keeps the main window busy: frame decoding and drawing share the editor's UI thread. A setting should open the Preview in a separate Brisa window (its own process and web view), so the main window stays responsive.

## Steps to reproduce

n/a

## Expected

Settings > Preview > "Open Preview in its own window". When on, the rail's Web Preview entry and links to local addresses open a new window for the project showing only the Preview. Nothing in the main window draws frames.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: macOS, Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Setting `preview.ownWindow` (off by default) in Settings > Preview.
- [x] On: opening the Preview opens one window per project, or focuses the existing address in it.
- [x] The window has the address bar, screens, themes, reload, back/forward.
- [x] Header like the main window's: glow, padding, close, minimize, maximize, the project's servers with refresh, reload and Devtools.
- [x] Setting `preview.enabled`: off hides the rail button, cards, window and menu entries, and stops the browser.
- [x] Docs updated (docs/preview-window.md).

## Notes

Click-to-open-file needs the main window and is not in the preview window. PR #320.
