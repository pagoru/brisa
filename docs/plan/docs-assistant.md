# Docs reader and assistant

Decided (D14): a way to read and edit documentation, and ask questions about it, without writing code.

## Docs card

- Opens Markdown docs from the **current project** (for example `/docs`) or from **another git repo** added as a docs source.
- Rendered view with a toggle to edit the Markdown; save writes the file (and can commit it).
- Sidebar with the docs index, search across all docs sources.
- Other repos are cloned into the IDE cache and pulled on open.

## Ask about the docs (Claude)

- A chat inside the docs card: "how does X work?", "where is Y described?", "update this section to say Z".
- **Scope is limited by design:** it can read docs, and edit Markdown files only when the user accepts the change. It does not touch code files.
- Answers link to the doc and heading they came from.

## Cost: is Claude free to integrate?

No. The Claude API is paid per token, with no free tier. Approximate prices per million tokens (input / output): Claude Haiku 5.5 $0.10 / $0.50, Claude Sonnet 5.5 $2 / $10, Claude Opus 5.5 $4 / $20.

Docs questions are small, so the cost is low. For example, one question with about 50K tokens of docs as context costs around half a cent on Haiku 5.5, or about 10 cents on Sonnet 5.5. Prompt caching lowers repeated questions about the same docs further.

How to sign in (options, to decide):

1. **API key or Console sign-in** (`ant auth login`), billed to an Anthropic Console account. Simplest and officially supported.
2. **Reuse a Claude Code install** on the same machine in a read-only mode. Uses the existing Claude plan, but terms for using it from another app need checking first.

## Open points

- Which model by default (Haiku 5.5 for cost, Sonnet 5.5 for quality)?
- Should it also answer questions about code (read-only), or strictly docs?
