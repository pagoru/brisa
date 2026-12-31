---
id: "0213"
type: feature
status: in-progress
priority: p2
area: editor
summary: Toggle in the AI Completion card to keep the model in memory while Brisa is open
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

Ollama takes a model out of memory after five minutes without use. The next suggestion waits until it is loaded again, which can take most of a minute. A toggle in the AI Completion card should keep it in memory while Brisa is open, so that suggestions always come fast.

## Acceptance criteria

- [ ] A toggle in the AI Completion card, also in Settings > AI. Off by default, as the model takes several GB of memory.
- [ ] While it is on, the model is loaded when Brisa opens and stays loaded without typing.
- [ ] Changing the model or the address applies to the new one.
- [ ] The memory is freed after Brisa closes, also if it crashes.
- [ ] No error is repeated while Ollama is not running.
- [ ] Tests, and `docs/ai-completion.md` updated.

## Notes

Ollama's `keep_alive` in `/api/generate` without a prompt loads the model and sets how long it stays; a later completion without it does not shorten that. Renewing a short time, rather than asking for ever (`-1`), is what frees the memory after a crash. Related: 0008, and 0212, on which it builds.
