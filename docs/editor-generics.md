# Generics in React files

`@lezer/javascript`, the grammar CodeMirror uses, reads two TypeScript forms in `.tsx` as broken JSX, which
colors their brackets like tags and breaks the code after them:

- A type parameter with a default: `<Extra = {},>(props) => ...`
- Type arguments on a tag: `<NavBar<Item> items={items}>`

`scripts/javascript-grammar.mjs` builds the package's grammar with both fixed into `app/client/editor/javascript/`,
and `vite.config.ts` uses it in place of the package. Run the script again after updating `@lezer/javascript`.
It stops if the text it changes is gone. Tests: `app/client/editor/generics.test.ts`.
