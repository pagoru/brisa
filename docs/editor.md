# Editor

## Syntax colors

They follow WebStorm's Darcula scheme (Islands Darcula theme). In JavaScript and TypeScript:

- Orange: keywords, primitive types (`number`, `string`...), `undefined`, commas and semicolons.
- Yellow: function and component declarations, variables holding a function, imported functions, method calls.
- Purple: properties. Imported variables like `useTranslation` are also bold italic.
- Green italic: `/** */` documentation comments.
- Matching brackets are yellow and bold on a green background.

Imports and function variables are colored by the TypeScript service, a moment after the rest. Type parameters are not told apart, and there are no inlay type hints yet.

Code: `app/client/editor/theme.ts`, `jsTokens.ts`, `jsColors.ts`, and `app/core/types/colors.ts`.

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

## Hover

Resting the pointer on code shows its type and documentation below. An import path shows the module's top comment.
