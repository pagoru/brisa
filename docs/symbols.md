# Symbols

In TypeScript and JavaScript, Brisa asks the [type service](plan/types.md) what a name really is. Usages and renames follow imports and exports, so another thing with the same name is never included.

## Cmd+click or Cmd+B

Ctrl+click on Linux and Windows.

- On a usage or an import: goes to the definition.
- On the definition: shows who uses it. With a single usage, goes straight to it.

Classes and ids go to their CSS rules, and rules to the markup, in HTML, CSS and more: see [class-names.md](class-names.md#from-a-class-to-its-rules-and-back).

## Links

Holding Cmd (Ctrl) underlines what a click would follow, with the hand cursor: names, imports, libraries and local addresses.

Stylesheets (`@import`, `@use`, `url()`) and imports of assets such as `.css`, `.svg` or `.json` open the file, next to the importing one or in `node_modules`. Import map aliases to assets are not resolved.

## Right-click a name

Go to Definition, Find Usages, Rename Symbol, [Extract Variable](extract-variable.md), Cut, Copy, Paste. Elsewhere the system's menu stays.

## Find Usages (Option+F7)

Lists each line by file. Arrows and Enter, or a click, open it. Imports and re-exports are not usages.

## Rename Symbol (Shift+F6)

Opens a field right at the name, with every line that will change listed below it as before and after. Uncheck a file or a line to leave it alone. Enter or the Rename button applies, Esc cancels.

- From a usage or an import, the definition is renamed too.
- A local alias (`a as b`) renames only the alias.
- A re-export keeps its public name: `export { newName as oldName }`.
- All files change, or none. Open editors update in place and are saved, unless auto save is off and they had unsaved text.
- Names declared in dependencies cannot be renamed.

Cmd+Z undoes one file at a time. A new name that is already taken is not detected: the editor then marks the error.

## Limits

- Values typed `any` have no known origin, so they are not found.
- Searches are remembered and the project loads in the background, see [usages-cache.md](usages-cache.md). A search right after opening a large project can still take a few seconds.
- Folders the type service skips (`dist`, `build`, `vendor` and such) are only searched where imported.
- Rust, PHP and Lua have the same through a [language server](language-servers.md). Other languages have no usages or rename.

Code: `app/core/types/usages.ts`, and in `app/client/editor/`: `typescript.ts`, `SymbolPopups.tsx`, `rename.ts`, `follow.ts`, `references.ts`. Tests: `editor/usages.test.ts`, `references.test.ts`.
