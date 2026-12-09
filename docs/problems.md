# Problems

Errors and warnings of the TypeScript and JavaScript files in the project.

- **Errors** are code problems: syntax errors, type errors, unresolved imports, browser code importing Deno-only modules.
- **Warnings** are missing types and setup checks: implicit `any` and other strictness rules (TypeScript 7xxx), unused names, deprecated uses.

## Where they show

- Project card: a file with errors has a red dot at the right of its row, one with only warnings a yellow dot, like an unsaved file. Its folders get the same dot. The name keeps its git color.
- Project card, bottom right (workflow status is at the bottom left): an error icon with its count (red) and a warning icon with its count (yellow). A zero is dim. Click opens the Problems card.
- Problems card (title bar menu > Problems): problems grouped by file, filter All, Errors or Warnings. Click a problem to open the file there.

## Styles and assets

Imports like `./footer.module.scss`, `./app.css`, `./logo.svg` or `?raw` / `?url` / `?inline` are not errors. Brisa adds declarations equal to Vite's `vite/client` (CSS modules give `{ readonly [key: string]: string }`, assets give a string URL), but only when the project has no Vite types of its own (`types: ["vite/client"]` or an included `vite-env.d.ts`). Click-through on such an import opens the file itself. Code: `app/core/types/assets.ts`.

## How they are found

Open editors report on every edit, after a short pause. The rest of the project is checked in the background, one file at a time, open files first, after the type service starts and after files change on disk. The scan waits while someone is typing, so it never slows typing (see [typing.md](typing.md)).

Code: `app/core/types/problems.ts` (sorting), `app/client/problems/` (store, badge, card), scan in `app/client/editor/typescript.ts`.

## Cache

The last results are saved in `.brisa/problems.json` (not committed), written a few seconds after a change and when the project closes, and not while typing. On open they show at once, until the scan replaces them file by file. Files that no longer exist drop out when a scan ends.
