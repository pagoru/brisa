# Duplicated code

In TypeScript and JavaScript, code that is written somewhere else in the project has a yellow warning on its first line: its length and where the other copy is. The tooltip goes to the other copies (up to three).

## What counts

- At least 50 tokens on at least 5 lines.
- Comments, spacing and imports are not compared.
- A copy may rename what its file declares (variables, parameters, functions, types), if it does so everywhere. Member names, strings, numbers and imported or global names must be the same.

## Not searched

- `*.d.ts` files, files that git ignores, and files over 400,000 characters.
- Other languages.

## Limits

- The warning is checked after an edit and when the editor gets focus.
- The Problems card lists it for open files only, as for [unused exports](unused-exports.md).

## Setting

Settings > Languages > TypeScript > Warn on duplicated code (`languages.typescript.duplicatedCode`, on by default).

## How

After a file's check the editor sends `duplicates` to the background type service. It hashes each run of 50 tokens of the file, looks for the same hashes in the project (tokens are kept per file until it changes), then extends each match.

Code: `app/core/types/duplicates.ts`; marks in `app/client/editor/typescript.ts`. Test: `app/client/editor/duplicates.test.ts`.
