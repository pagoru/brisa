# Editor

## Syntax colors

They follow WebStorm's Darcula scheme (Islands Darcula theme). In JavaScript and TypeScript:

- Orange: keywords, primitive types (`number`, `string`...), `undefined`, commas and semicolons.
- Yellow: functions, methods and components, where declared or called. Italic if static.
- Purple: properties, italic for static fields and enum members. Bold italic for imported, exported and global variables (`console`).
- Teal: type parameters.
- Olive: decorators. Green italic: `/** */` documentation comments. Addresses in comments are underlined.
- Class, interface and type names keep the text color, as in WebStorm.
- Matching brackets are yellow and bold on a green background.

The grammar colors the file at once and the TypeScript service refines it a moment later. The service also covers what the grammar cannot parse, such as generic signatures inside an interface.

CSS, HTML, TOML, Markdown, Rust and shell follow WebStorm's colors for each language. In JSON and YAML each value type has its own color: purple keys, green text (unquoted YAML too), blue numbers, orange booleans and olive `null`. Markdown fenced blocks are colored by their language.

Gaps: shell function names, Rust doc comments, and no inlay type hints.

Code: `app/client/editor/syntax.ts` (per language), `jsTokens.ts`, `yamlTokens.ts`, `typeColors.ts`, and `app/core/types/colors.ts`. Tests: `editor/highlight.test.ts` and `jsTokens.test.ts`.

## Env files

In `.env`, `.env.local` and `.env.*` files, values are hidden by default and show as `••••••••`. Keys, comments and layout stay visible.

- Click a mask to show that value and edit it. The "hide" link after a shown value hides it again.
- The bar at the top of the file has Show all / Hide all.
- Every open starts hidden. What is shown is never saved.
- Copying a selection over a hidden value copies the mask, not the secret. Cutting over one is refused. The caret skips hidden values.
- Values are found per line (`KEY=value`, `export KEY=value`, quoted or not, trailing `# comment` kept visible). Multi-line quoted values only hide the first line.

Gap: project search results still show the line text.

Code: `app/client/editor/envValues.ts`. Test: `envValues.test.ts`.

## Color values

Color values are painted with their own color in every file:

- `#rgb`, `#rrggbb` with or without alpha, `0xrrggbb`, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`.
- Named colors like `tomato`, only where used as a color: a stylesheet value, or `color`, `background`, `fill`, `stroke`, `border` and similar. In JavaScript, TypeScript and JSON the name has to be quoted.
- The square before a color opens the system color picker. The new color keeps the notation, letter case and alpha; a named color becomes hex. `lab`, `lch`, `oklab` and `oklch` have no square.
- Settings > Editor turns off the highlight or just the picker.

CSS variables and preprocessor variables are not resolved.

Code: `app/client/editor/colors.ts` and `colorValues.ts`.

The popups below are for TypeScript and JavaScript.

## Completion

- Opens after a dot or while typing a name. Ctrl+Space asks for it.
- Each row has a round icon for its kind (method, function, property, variable, class, interface, type, enum), the name with the typed letters in bold, its parameters, and its type at the right.
- The selected row's signature and documentation show beside the list.
- Letters can skip: `gEBI` finds `getElementById`.
- Enter or Tab inserts. Esc closes.

Only the first 40 rows get parameters and a type, to stay fast. There is no automatic import yet.

Code: `app/client/editor/completion.ts`, and `app/core/types/main.ts` for the service.

## Usages and rename

See [symbols.md](symbols.md).

## Hover

Resting the pointer on code shows its type and documentation below. An import path shows the module's top comment.

## Regular expressions

In JavaScript and TypeScript each part of a `/.../` literal has its own color: plain text (blue), groups (tan), character classes like `[a-z]`, `\d` and `.` (green), quantifiers (purple), anchors (orange, bold), escapes (teal), `|` (yellow, bold) and flags (olive). WebStorm uses fewer colors here.

Resting on a literal explains it in plain words, one row per part, indented inside groups. Pointing at a row marks that part in the pattern. An invalid pattern shows the error instead. It is worked out locally.

Patterns passed as strings to `new RegExp` and the find bar are not colored or explained.

Code: `app/client/editor/regex.ts` and `regexHover.ts`.
