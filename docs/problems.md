# Problems

Errors and warnings of the TypeScript and JavaScript files in the project.

- **Errors** are code problems: syntax errors, type errors, unresolved imports, browser code importing Deno-only modules.
- **Warnings** are missing types and setup checks: implicit `any` and other strictness rules (TypeScript 7xxx), unused names, deprecated uses.

## Where they show

- Project card: a file with errors has a red dot at the right of its row, one with only warnings a yellow dot, Its folders get the same dot. The name keeps its git color. A file with unsaved text has a white dot before it, and its folders too. Both dots can show together. The unsaved state is shared by the editor tabs and the tree (`app/client/editor/unsavedStore.ts`).
- Project card, bottom right (workflow status is at the bottom left): an error icon with its count (red) and a warning icon with its count (yellow). A zero is dim. Click opens the Problems card.
- Problems card (title bar menu > Problems): problems grouped by file, filter All, Errors or Warnings. Click a problem to open the file there.

## How they are found

Open editors report on every edit, after a short pause. The rest of the project is checked in the background, one file at a time, open files first, after the type service starts and after files change on disk. The scan waits while someone is typing, so it never slows typing.

Code: `app/core/types/problems.ts` (sorting), `app/client/problems/` (store, badge, card), scan in `app/client/editor/typescript.ts`.
