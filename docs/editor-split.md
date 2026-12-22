# Split view

Right-click an editor tab and pick **Split** to show the same file in two editors side by side, each half the width of the card. It is useful for large files: read one part on the left while you write on the right. **Unsplit** goes back to one editor. A split tab stays split when the project opens again, with each pane at its own place.

Only text files have the item. Markdown, `.http` requests, archives and images (except SVG) do not.

## The two panes

Both are full editors: shortcuts, find and replace, completion, problems, hover, change markers and folding work in either one. Each has its own caret, scroll, folds, find bar and line:column badge.

The text is one. An edit in a pane shows in the other as it is made, and so does a reload from disk. There is one undo history and one save: Undo in either pane takes back the last edit, wherever it was made, and shows it in the pane you are in while the other stays where it was.

Go to Definition, the searches and Reformat Code act on the pane that had the focus last.

## In the code

- `app/client/editor/pair.ts` joins two editors. `relay` turns the changes of one into the change for the other, marked so that it does not go back. The first editor has the undo history; Undo in the second one runs there.
- `EditorCard.tsx` makes both with `createEditor`. The first one owns the saves, the buffer, the draft and the type service's copy of the file. Splitting adds the second and leaves the first alone, so nothing it holds is lost.
- Both panes ask the type service about the same text at the same time. `shared` in `editor/typescript.ts` gives them one answer, so the split does not double the checks.
