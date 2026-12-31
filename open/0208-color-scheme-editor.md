---
id: "0208"
type: feature
status: open
priority: p2
area: settings
summary: Edit the colors of a color scheme in Settings, with a preview on sample code before applying
assignee: ""
resolution: ""
created: 2026-12-31
---

## Description

The colors of the code can be changed only by editing a JSON file. A page in Settings should allow it with color pickers, and show how the result looks before it is used.

## Steps to reproduce

n/a

## Expected

- A page in Settings lists the colors of the scheme: those of the editor (background, text, selection, cursor...) and those of each kind of token, with bold, italic and underline.
- Beside it, sample code shows the scheme with the changes at once, in a language to choose. Pointing at or clicking a word of the sample goes to its color.
- Open editors do not change until **Apply**. **Cancel** drops the changes, and each color can go back to that of the base scheme.
- Changing one of Brisa's schemes makes a copy with a name to choose.

## Actual

Settings > Editor > Color scheme picks a scheme, copies or imports it, and opens its file in the editor. There is no form and no preview.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] Every entry that a scheme file accepts can be changed, also the colors of a single language.
- [ ] The preview uses the same colors as a real editor, in at least TypeScript, PHP, Rust, HTML and CSS.
- [ ] Nothing outside the preview changes before Apply.
- [ ] Applying writes the file in `schemes/` and keeps its comments and the entries the page does not know.
- [ ] Leaving with changes not applied asks first.
- [ ] Tests, and `docs/color-schemes.md` updated.

## Notes

- Goes on from 0017 and 0115, which are done: 0017 asked for a sample in Settings, but there is none today.
- Code: `app/client/schemes/` (`SchemePicker.tsx`, `scheme.ts` turns a scheme into CSS for chosen surfaces, `store.ts`).
- The colors of the window (`appearance.theme`) are not part of this. Those of a single project are in 0104.
