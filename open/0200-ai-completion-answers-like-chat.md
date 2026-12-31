---
id: "0200"
type: bug
status: in-progress
priority: p1
area: editor
summary: Inline AI completion answers like a chat instead of continuing the line
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

With `ai.completion.enabled` on, the gray text is not the rest of the line: the model answers as if the code were a question in a chat, repeating the code from the start or explaining it.

## Steps to reproduce

1. Run Ollama with `qwen2.5-coder:7b` (the default model) and turn on Settings > AI > Inline completion.
2. In a new file, type `function add(a: number, b: number) {`, Enter, `return ` and stop, with nothing after the cursor.
3. Read the suggestion.

## Expected

Only the text that is missing at the cursor, such as `a + b;`.

## Actual

The whole function again, as a chat answer.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The body sent to Ollama always makes it use the fill-in-the-middle template, also with the cursor at the end of the file.
- [ ] At the end of a file, in the middle of one and before a closing bracket, the suggestion continues the line and repeats nothing before the cursor.
- [ ] An answer that is prose or a Markdown code block is not shown.
- [ ] A model that cannot fill a gap gives the usual failed background task, never a chat answer.
- [ ] A Rust test covers the empty suffix, and `docs/ai-completion.md` is updated.

## Notes

- Cause confirmed at the end of a file, by calling Ollama 0.40.25 directly with the body of `question()` in `app/core/src/ai.rs`: with `"suffix": ""` it answers `function add(a: number, b: number) {\n  return a + b;\n}`; with `"suffix": "\n}\n"` it answers `a + b;`. The model's template starts with `{{- if .Suffix }}`, so an empty suffix falls to the chat template.
- `"suffix": "\n"` already avoids it. Another way is `raw: true` with the model's own marks, as is done for StarCoder.
- Not checked: whether it also happens with text after the cursor. Related: 0008.
