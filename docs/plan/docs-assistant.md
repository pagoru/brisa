# Docs card

Decided (D14): a card to read and edit documentation. **No Claude or other AI integration.**

## Behavior

- Opens Markdown docs from the **current project** (for example `/docs`) or from **another git repo** added as a docs source.
- Rendered view with a toggle to edit the Markdown; save writes the file.
- Sidebar with the docs index, search across all docs sources.
- Other repos are cloned into the IDE cache and pulled on open. Edits there can be committed and pushed from the git card.

## Config

In `brisa.json`:

```jsonc
"docs": {
  "sources": [
    "docs",                                   // folder in this project
    "https://github.com/<owner>/<repo>#docs"  // folder in another repo
  ]
}
```
