# Page width line

A thin vertical line shows where a line of code gets longer than Prettier allows. It is right after column `printWidth`: with Prettier's default of 80, where column 81 starts. A formatted line can touch it, not cross it.

Setting: Page width line (`editor.widthLine`), on by default.

## Which width

The one Prettier uses for that file:

1. The closest folder, going up, with a Prettier config: `package.json` (`prettier`), `.prettierrc` in any format, or `prettier.config.*`. Only that one is read. Its last matching `overrides` entry wins.
2. `max_line_length` in `.editorconfig`, when the config sets no width. `off` removes the line.
3. `prettier.printWidth` in [`brisa.json`](project-settings.md), only when no config file above applies to the file.
4. 80.

Prettier does not have to be pinned or installed. A change to any of these files moves the line in the open editors.

## Configs written as code

A `.js` or `.ts` config is read, never run, so opening a project does not run its code. A plain `printWidth: 100` at the top of the config object is found, also in a shared config from `node_modules`. A computed width or `overrides` in code are not, and the line stays at the width found, or at 80.

## Code

- `app/core/src/print_width.rs`: finds the width, for many files at once.
- `app/client/editor/widthLine.ts`: draws it as a background of the text, in `ch`, so it follows the font and zoom without measuring.
