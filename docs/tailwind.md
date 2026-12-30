# Tailwind in stylesheets

- After `@apply`, each class reads as a class: variants and `--variables` have their own colors, and so has the name after `@utility`.
- `@utility name` counts as a rule of `.name`: go to definition and Find Usages work from markup and from `@apply`, variants included (`md:name`).
- Hovering such a class shows the block, the CSS Tailwind makes of it and its file and line. Completion shows the file instead of a `u`.
- Functional utilities (`@utility tab-*`) are only colored as CSS.

The first search reads the project in short turns, so typing goes first; later ones read only what changed. Files git ignores and folders such as `node_modules` and `dist` are left out.

Not found: names built at run time (`` `btn-${size}` ``), `styles.name` of CSS modules, `classList`, selectors in scripts, and the rules of `.sass` and `.styl` files.

Completion in markup is in [class-names.md](class-names.md).

Code: `app/client/editor/tailwindCss.ts` (colors, card), `tailwindMarks.ts`; `app/core/types/classText.ts`, `classes.ts`. Test: `tailwindMarks.test.ts`.
