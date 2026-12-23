---
id: "0125"
type: feature
status: open
priority: p2
area: editor
summary: A menu of text tools (Alt+M) for the selection: increment, decrement and number sequences, sort, shuffle, reverse and deduplicate lines, swap quotes
assignee: ""
resolution: ""
created: 2026-12-23
---

## Description

Changing numbers or the order of many lines is done by hand, one line at a time. IntelliJ has a plugin for it, String Manipulation: Alt+M opens a menu with tools for the selected text. Brisa should have the ones used most.

## Steps to reproduce

n/a

## Expected

**Text Tools**, on Alt+M in both keymaps and in the menu of the editor, opens a menu at the cursor. Arrows and Enter, typing to filter, or a click choose a tool. It acts on the selection, or on each one when there are several.

Numbers:

- **Increment** and **Decrement**: every number selected goes up or down by one.
- **Create Sequence**: the first number stays and each one after it is one more than the previous: `5, 5, 5` becomes `5, 6, 7`.

Lines:

- **Sort**, ascending and descending
- **Reverse** the order
- **Shuffle**
- **Remove Duplicates**, keeping the first of each

Text:

- **Swap Quotes**: single ones become double and the other way around.

## Actual

n/a

## Acceptance criteria

- [ ] Negative numbers work, and leading zeros keep their width: `009` becomes `010`.
- [ ] Without a selection, the number tools act on the number at the cursor, and Swap Quotes on the string around it. The line tools ask for a selection.
- [ ] Line tools take whole lines, also when the selection starts or ends inside one. The last line of a file without a line break at its end does not get joined to another.
- [ ] Sorting puts `item2` before `item10`.
- [ ] Swap Quotes escapes the quotes that need it inside, so that the string says the same. It leaves alone, and says so, where the kind of quotes changes the meaning, as in PHP with `"$name"` or in Rust.
- [ ] Each tool is one undo step, keeps the text selected so that another can follow, and keeps the line endings.
- [ ] Each tool is also in Search actions, and can have its own key.
- [ ] On macOS, where Option+M writes a character, the default key does not get in the way of typing.
- [ ] Tests for each tool, a page in `docs/` and `docs/shortcuts.md` updated.

## Notes

- The plugin has many more, such as changing case (camelCase, snake_case), aligning or encoding. Adding a tool should take one entry in a list, so that more can come later.
- Code: `app/client/keymap/bindings.ts`, `app/client/editor/actions.ts`, `app/client/find/actions.ts`.
- Can be split in PRs: the menu with the numbers, then lines and quotes.
