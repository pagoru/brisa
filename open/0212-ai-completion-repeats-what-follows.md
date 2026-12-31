---
id: "0212"
type: bug
status: in-progress
priority: p1
area: editor
summary: Inline AI completion adds a closing bracket or lines that are already below the cursor
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

The gray text often ends with a `}` that is already in the next line, so accepting it breaks the code. The model does not only fill the gap: it goes on past the end of the block, and repeats or invents what comes after it.

## Steps to reproduce

With `qwen2.5-coder:7b`, `|` is the cursor:

1. `function sortByAge(list) {`, `  |`, `}`: the answer ends with `}`.
2. `  pop() {`, `    |`, `  }` in a class: it closes the method and writes `peek()` and `isEmpty()` too.
3. `const names = users.map(|)`: it closes the call and adds a `console.log`.
4. `import { readFile } from "|";`: it adds a second import.
5. `const a = 1;|` above `const b = 2;`: it repeats the lines below.
6. The same with `end` in Lua and `done` in a shell script.

## Expected

Only what is missing between the cursor and the text after it. A bracket that nothing closes yet is still closed.

## Actual

Only an answer whose very end is the rest of the cursor's own line is cut.

## Environment

- Brisa version / commit: master 6de9f24 with the fix of 0200
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] A bracket or quote opened before the cursor is not closed again when the text after the cursor closes it.
- [ ] It is closed when nothing does, also inside another block.
- [ ] Lines that already follow the cursor are not repeated.
- [ ] In a Markdown file a code block can be suggested.
- [ ] Tests with real answers of the model, and `docs/ai-completion.md` updated.

## Notes

Code: `worthShowing` in `app/client/ai/ghost.ts`. Related: 0008, 0200, on which it builds.
