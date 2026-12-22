---
id: "0091"
type: feature
status: done
priority: p2
area: editor
summary: Color and complete HTML inside strings like in an HTML file
assignee: "pagoru"
resolution: "PR #338"
created: 2026-12-22
---

## Description

HTML written inside a string of another language, such as `'<b>You receive</b>'`, is plain string color and completes nothing. It should work like normal HTML, as SQL in strings does (0013), with `"`, `'` and `` ` ``.

## Steps to reproduce

n/a

## Expected

- In TypeScript, JavaScript, PHP and Rust strings, HTML has the colors of an HTML file, also `style` attributes and `<style>` blocks.
- Completion offers tags, attributes, attribute values, closing tags, and CSS inside `style`.
- `>` and `</` write the closing tag; the tag pair at the cursor is marked.
- What is inserted never ends the string it is in: inside `"…"` attribute values get `'`.
- Strings that only contain a `<`, such as `a < b`, `Array<string>` or `<file>`, stay strings.
- Interpolations keep the colors of their language.
- A setting turns it off.

## Actual

n/a

## Environment

- Brisa version / commit: master 733a724
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] HTML is colored and completed with the three kinds of quotes.
- [x] Ordinary strings with a `<` are not colored.
- [x] Typing stays responsive in large files (docs/editor-typing.md).
- [x] Tests for detection, colors and completion; docs updated.

## Notes

SQL in strings: `app/client/editor/sqlText.ts`, `sqlStrings.ts`, `sql.ts`.
