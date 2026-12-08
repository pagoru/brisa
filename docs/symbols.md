# Symbols

In TypeScript and JavaScript, Brisa asks the [type service](plan/types.md) what a name really is. Usages and renames follow imports and exports, so another thing with the same name is never included.

## Cmd+click or Cmd+B

Ctrl+click on Linux and Windows.

- On a usage or an import: goes to the definition.
- On the definition: shows who uses it. With a single usage, goes straight to it.

## Right-click a name

Go to Definition, Find Usages, Rename Symbol, Cut, Copy, Paste. Elsewhere the system's menu stays.

## Find Usages (Option+F7)

Lists each line by file. Arrows and Enter, or a click, open it. Imports and re-exports are not usages.

## Rename Symbol (Shift+F6)

Shows every line that will change before anything does.

- From a usage or an import, the definition is renamed too.
- A local alias (`a as b`) renames only the alias.
- A re-export keeps its public name: `export { newName as oldName }`.
- All files change, or none. Open editors update in place and are saved, unless auto save is off and they had unsaved text.
- Names declared in dependencies cannot be renamed.

Cmd+Z undoes one file at a time. A new name that is already taken is not detected: the editor then marks the error.

## Limits

- Values typed `any` have no known origin, so they are not found.
- The first search of a project reads all its sources and can take a few seconds.
- Folders the type service skips (`dist`, `build`, `vendor` and such) are only searched where imported.
- Other languages have no usages or rename.

Code: `app/core/types/usages.ts`, and in `app/client/editor/`: `typescript.ts`, `SymbolPopups.tsx`, `rename.ts`. Tests: `editor/usages.test.ts`.
