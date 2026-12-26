# Import copied names on paste

Copy the whole name of something exported and paste it in another TypeScript or JavaScript file: its import is added too.

| Copied | Pasted in another file |
|---|---|
| `something` of `export const something = 123` | the name, and its import |
| `something` of `const something = 123`, not exported | only the text |
| `some`, a part of the name | only the text |
| `const something =`, more than the name | only the text |

- It also works where the name is only used: the import points to where it is exported.
- In a library file, the import is of the package, as in `import { addDays } from "date-fns"`: by its key in `deno.json`, its name in `package.json`, or `node:fs` for Node's own. A name that the package does not let others import is pasted as text.
- Consts, functions, classes, types, interfaces and enums all work, also a type on an empty line, a file with syntax errors, and names shared between Deno and browser code.
- A type is imported with `type`, a default export without braces.
- The name joins the file's import of that module. A new import goes after the last one, with the file's quotes and semicolons, and its line lights up for a moment. Paths are those of [auto-import](import-paths.md#auto-import-uses-the-alias).
- Undo takes out the import first, then the name.

Nothing is added when the file has the name already, or when the paste is in a string, a comment, an import, after a dot, as a key, or beside other letters. Several cursors and Cmd/Ctrl+Shift+V paste only text.

## Setting

Settings > Languages > TypeScript > Import copied names on paste (`languages.typescript.importOnPaste`, on by default).

## Code

- `app/client/editor/pasteImport.ts`: remembers the last copy, asks the type service, adds the edit. The answer may come after more typing, so its places are moved along.
- `app/core/types/pasteImport.ts`: `copiedName` (what a copied text stands for, asked on copy) and `pasteEdit` (asked on paste). Tests in `pasteImport.test.ts`.
