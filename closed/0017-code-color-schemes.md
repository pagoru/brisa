---
id: "0017"
type: feature
status: done
priority: p3
area: settings
summary: Choose and define the color scheme of the code
assignee: "cout970"
resolution: "PR #277"
created: 2026-12-18
---

## Description

The colors of the code come with `appearance.theme` (Darcula, Dark, Light). Some people like the window as it is and want other colors for the code, above all their own.

## Steps to reproduce

n/a

## Expected

- New setting `editor.colorScheme`: by default the one of the theme, plus a few well-known schemes, dark and light.
- Your own schemes: files in `~/.config/brisa/schemes/`, each with a name, a base scheme and the colors it changes. They show in the same list and apply when saved.
- A scheme covers the kinds of token (keyword, string, number, comment, function, property, type, tag…) with color, bold and italic, and the editor's background, text, selection, cursor, active line and line numbers.
- Settings shows a sample of code in the chosen scheme, and can copy a scheme to start your own.
- Importing an IntelliJ scheme (`.icls`) makes one of these files.

## Actual

n/a

## Environment

- Brisa version / commit: master 840dbf9
- OS and version: Arch Linux, kernel 6.18.68-2-lts
- Deno / Node versions: Deno 2.9.3, Node 25.1.0

## Acceptance criteria

- [ ] The default looks exactly as today in the three themes.
- [ ] Switching applies at once to editors, diffs, Markdown code and popups.
- [ ] A mistake in a scheme file is reported with its line and the rest still applies.
- [ ] Importing an exported `.icls` keeps its main colors.
- [ ] Schemes travel with settings sync.
- [ ] Tests; docs/settings.md updated, with the format of the file documented.

## Notes

The colors are already variables, `--syn-*` in `app/client/tokens.css`, given to tokens in `app/client/editor/syntax.ts`. The person who asked has a scheme of their own: ask them for it as the first real one to try. Check the license of each bundled scheme.
