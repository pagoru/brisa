# Problems

Errors and warnings of the TypeScript, JavaScript and JSON files in the project.

- **Errors** are code problems: syntax errors, type errors, unresolved imports, browser code importing Deno-only modules.
- **Warnings** are missing types and setup checks: implicit `any` and other strictness rules (TypeScript 7xxx), unused names, deprecated uses.

## Where they show

- Project card and tabs: a file with errors has its name underlined with a red squiggle, one with only warnings a yellow squiggle (worst wins). Its folders in the tree get the same squiggle. No dots. The name keeps its git color.
- Project card, bottom right (workflow status is at the bottom left): an error icon with its count (red) and a warning icon with its count (yellow). A zero is dim. Click opens the Problems card.
- Problems card (rail at the right): problems grouped by file, filter All, Errors or Warnings. Click a problem to open the file there.

## JSON files

`.json` and `.jsonc` files are checked in the client (no type service), both while editing and in the background scan (files under 1 MB).

- **Errors:** syntax errors (missing colon, quote or comma, unclosed brace or bracket) and trailing commas.
- **Warnings:** duplicate keys in one object, and comments.
- `.jsonc`, `tsconfig*.json`, `jsconfig.json`, `deno.json` and `brisa.json` allow comments and trailing commas.
- Settings files and `brisa.json` keep their own checks, see [settings.md](settings.md).

Code: `app/client/editor/jsonProblems.ts` (checks, tested), `jsonScan.ts` (background).

## Styles and assets

Imports like `./footer.module.scss`, `./app.css`, `./logo.svg` or `?raw` / `?url` / `?inline` are not errors. Brisa adds declarations equal to Vite's `vite/client` (CSS modules give `{ readonly [key: string]: string }`, assets give a string URL), but only when the project has no Vite types of its own (`types: ["vite/client"]` or an included `vite-env.d.ts`). Click-through on such an import opens the file itself. Code: `app/core/types/assets.ts`.

## How they are found

Open editors report on every edit, after a short pause. The rest of the project is checked in the background, one file at a time, open files first, after the type service starts and after files change on disk. The scan waits while someone is typing, so it never slows typing (see [typing.md](typing.md)).

The background scan skips files git ignores (all `.gitignore`s, `.git/info/exclude`, global excludes, asked from `git ls-files --exclude-standard`), tracked files excepted, and generated folders (`node_modules`, `dist`, `build`, `target` and the like, also outside git). Problems already shown for a file that became ignored are dropped at the next scan. Settings > Editor > Check ignored files (`problems.includeIgnored`, off) brings ignored files back. Code: `app/core/types/ignored.ts`.

Problems are saved per project and shown at once on open, see [problems-cache.md](problems-cache.md).

Code: `app/core/types/problems.ts` (sorting), `app/client/problems/` (store, badge, card), scan in `app/client/editor/typescript.ts`.

Clicking a problem opens the file in an editor card, never as a tab of the Problems card (Problems is a list card like Project).
