---
id: "0004"
type: feature
status: done
priority: p2
area: settings
summary: Choose and edit the keymap, with an Eclipse keymap
assignee: "cout970"
resolution: "PR #266"
created: 2026-12-17
---

## Description

Brisa has one fixed WebStorm-like keymap; the vision says it is user-editable (docs/vision/look-and-feel.md). Eclipse users cannot work comfortably without their keys. Add a selectable **Eclipse** keymap and per-user overrides, without changing the default keymap.

## Steps to reproduce

n/a

## Expected

- Setting `keymap`: `webstorm` (default, today's keys) or `eclipse`, in the user's settings.json.
- `eclipse` reproduces IntelliJ's bundled "Eclipse" keymap (parent `$default`): file `keymaps/Eclipse.xml` of the `keymap-eclipse` plugin in JetBrains/intellij-community (Apache-2.0). Map every action Brisa has; actions Brisa lacks are skipped and listed in the docs. Examples: Ctrl+Shift+R open file, Ctrl+Shift+T go to class/symbol, Ctrl+O file structure, Ctrl+F find with replace, Ctrl+H find in files, Ctrl+G usages, F3 / Ctrl+click definition, Alt+Shift+R rename, Ctrl+L go to line, Ctrl+D delete line, Ctrl+Alt+Down duplicate line, Alt+Up/Down move statement, Ctrl+Shift+F and Ctrl+Alt+L format (0011), Ctrl+1 / Alt+Enter quick fix, Ctrl+Shift+W close all, Ctrl+PageUp/Down tabs, Ctrl+E recent files (0010, from `$default`).
- Brisa-only actions without an Eclipse key keep theirs unless they clash (e.g. Ctrl+Shift+M is quick fix in Eclipse, card minimize in Brisa); clashes are resolved in favor of Eclipse and documented.
- Overrides: the user can rebind or unbind single actions in settings.json, on top of the chosen keymap.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Default keymap unchanged for users who do not set `keymap`.
- [ ] Switching keymap applies at once, without restart.
- [ ] Overrides beat the keymap; conflicts and unknown actions are reported in Settings.
- [ ] Shortcut labels (app/client/keys.ts) and Search actions show the active keys.
- [ ] Test case, the reporter's own overrides on top of `eclipse`, all expressible in settings.json: Ctrl+/, Ctrl+NumpadDivide and Ctrl+Minus toggle line comment; Ctrl+NumpadSubtract collapses (fold region / all); Right arrow accepts inline completion (0008) when one is shown; Ctrl+Shift+G opens inline AI chat (unbind it if absent); Run Anything and Bookmarks unbound.
- [ ] docs/shortcuts.md and docs/settings.md updated.

## Notes

Related: 0007 (Eclipse's Ctrl+F already opens replace), 0008, 0010, 0011.
