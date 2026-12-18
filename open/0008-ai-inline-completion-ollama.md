---
id: "0008"
type: feature
status: in-progress
priority: p3
area: editor
summary: Inline AI completion with a local Ollama model
assignee: "cout970"
resolution: ""
created: 2026-12-17
---

## Description

Ghost-text inline completion (accept with Tab) powered by a local model served by Ollama, such as StarCoder2, with no cloud calls.

## Steps to reproduce

n/a

## Expected

Off by default. Settings: `ai.completion.enabled`, `ai.completion.endpoint` (default http://localhost:11434), `ai.completion.model` (e.g. starcoder2:3b). Fill-in-the-middle prompt with text before and after the cursor, debounced, cancelled on typing. Tab accepts, Esc dismisses.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Disabled by default; no requests when off.
- [ ] No Ollama running: silent, one status hint.
- [ ] Typing stays responsive (see docs/typing.md).
- [ ] Docs added.

## Notes

Pull request: #268. Close this when it merges.
