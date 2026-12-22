# Go to Line

Cmd+L (Ctrl+L on Linux and Windows) opens a small card over the top of the editor, in the style of the [editor popups](editor-popups.md) (issue 0081). It opens with the current line selected and shows how many lines the file has. The text does not move.

| Typed | Goes to |
| --- | --- |
| `12` | Line 12 |
| `12:5` | Line 12, column 5 (from 1, like the position badge) |
| `:5` | Column 5 of the current line |
| `+3` / `-3` | 3 lines down / up |
| `50%` | Halfway through the file |

- Enter goes and puts the line in the middle. Past the end, it stops at the last line.
- Anything else gets a red border, and Enter does nothing.
- Esc or a click elsewhere closes it.

It belongs to its editor, so each pane of a split view has its own. Code: `app/client/editor/gotoLine.ts` and `gotoLine.css`; test: `gotoLine.test.ts`.
