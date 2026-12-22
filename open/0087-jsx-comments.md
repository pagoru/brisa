---
id: "0087"
type: bug
status: in-progress
priority: p1
area: editor
summary: Commenting lines in React code adds // or broken markers between JSX children, and uncommenting leaves braces behind
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Line comment in a React file is often wrong. Between JSX children a comment has to be `{/* */}`, since `//` shows as text.

## Steps to reproduce

1. Open a React component in a `.js` or `.tsx` file.
2. Toggle a line comment on a child element, a closing tag, a `{...}` line, or a selected element over several lines.
3. Put the cursor inside a `{/* <i /> */}` and toggle again.

## Expected

Each line becomes `{/* ... */}`, and toggling again brings the original text back.

## Actual

- `.js` files always get `//`.
- Closing tags and `{...}` lines get an empty `{/*  */}` or `/*  */` at the cursor.
- An element over several lines gets one comment that can end in the middle of the closing tag.
- Uncommenting from inside leaves `{<i />}`.

## Environment

- Brisa version / commit: 733a724
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Lines between JSX children use `{/* */}`; attributes and plain code keep `//`.
- [ ] Commenting and then uncommenting gives back the same text.
- [ ] Works in `.tsx`, `.jsx` and `.js`.
- [ ] Docs updated.

## Notes

n/a
