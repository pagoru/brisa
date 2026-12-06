# Editor engine

The UI is web-based (Tauri), so the editor is a web component. Three options:

| | **CodeMirror 6** | **Monaco** (VS Code's editor) | **Custom** |
| --- | --- | --- | --- |
| Size | ~300 KB for what we need, modular | ~5 MB, all or nothing | Whatever we write |
| Speed | Fast, renders only the viewport | Fast, but heavy startup | Unknown, months of work |
| TS intelligence | Through our LSP client | Built-in TS worker (browser TS only, no Deno) | Through our LSP client |
| Theming | CSS + small theme object | Own theme format, harder to match Islands exactly | Full control |
| Mobile (iPhone later) | Works well on touch | Poor on mobile | Depends |
| Customization | Very high (extensions API) | Medium | Full |

Chosen: CodeMirror 6. Types now come from our TypeScript service, not an LSP ([types.md](types.md)).

## Recommendation: CodeMirror 6

- **Deno needs a real LSP anyway.** Monaco's built-in TS worker does not understand Deno (`jsr:`, `npm:` specifiers, Deno globals). Once we run `deno lsp` and the TS language server, Monaco's main advantage disappears.
- **Light and fast** fits the project goal.
- **Easy to theme** to Darcula Islands with plain CSS.
- **Touch friendly,** which keeps the iPhone option open.
- **Custom editor** is not worth it: selection, IME, accessibility and undo alone take months.

## LSP features to wire into CodeMirror

- Completion, hover, signature help, diagnostics, formatting.
- Go to definition and references, including into:
  - project imports and `node_modules`,
  - Deno remote/JSR/npm deps (served by `deno lsp` through `deno:` virtual documents),
  - built-in lib types (`lib.dom.d.ts`, `lib.deno.ns.d.ts`, Node `@types`).
- Rename, code actions, find usages, document symbols.
- Read-only tabs for virtual and library documents.

Existing community packages (`codemirror-languageserver` and similar) can be a starting point, but a small own client in TS is likely simpler and easier to control.
