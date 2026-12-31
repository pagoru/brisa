---
id: "0214"
type: feature
status: in-progress
priority: p2
area: editor
summary: Choose in the AI Completion card how long the suggestions are
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

A select in the AI Completion card to change at any time how much inline AI completion suggests: less than a line, the whole line, or several lines.

## Acceptance criteria

- [ ] A select in the card, also in Settings > AI, that applies to the next suggestion.
- [ ] Short: a few words, never half a word, and at most the rest of the line.
- [ ] Line: up to the end of the line.
- [ ] Long: several lines. It is the default, as suggestions already had several lines.
- [ ] The shorter ones do not wait for text that is then thrown away.
- [ ] Tests, and `docs/ai-completion.md` updated.

## Notes

Related: 0008, 0212, and 0213, on which it builds.
