# Indent guides, paste and moving code

## Guides
Dotted vertical lines at each indent level, drawn as line backgrounds on the visible lines only, so large files stay cheap. The block around the caret has a brighter guide: the body of the line you are on if it opens a block, otherwise the block you are inside. In JSX and HTML this shows tag scope, because the guide runs from below the opening tag to the closing one. Blank lines inherit the smaller indent of their neighbors. Setting: Indent guides.

## Paste
Multi-line pastes are re-indented to the line they land on, keeping the relative indentation. Whole indented lines are rebased to the target; text copied from mid-line has its first line placed at the caret. Plain logic, no Prettier. Cmd+Shift+V (Ctrl+Shift+V) pastes as is. Setting: Reindent on paste.

## Moving code
| Keys | Action |
| --- | --- |
| Option+Shift+Up/Down | Move line or selected lines |
| Cmd+Shift+Up/Down | Move statement: the line, its indented body and the closing `}`, `)` or `</tag>`, swapped with the sibling above or below |
| Tab / Shift+Tab | Indent / outdent the selection |

Statements are found by indentation, so they work in any language. A multi-line selection moves as lines.

Code: `app/client/editor/indent.ts` (logic, tested), `guides.ts`, `paste.ts`, `move.ts`.
