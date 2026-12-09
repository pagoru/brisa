# Deprecated names

In TypeScript and JavaScript, a name whose declaration has a JSDoc `@deprecated` tag is struck through, where declared and where used. It covers variables, functions, classes, types, enums, methods, properties and imports.

Settings > Editor > Strike through deprecated (`editor.strikeDeprecated`, on by default) turns it off.

The type service answers on every edit (after a short pause) and after files change on disk.

Code: `app/core/types/deprecated.ts` (declarations plus the service's deprecated suggestions) and `app/client/editor/deprecatedStrike.ts`. Tests: `app/client/editor/deprecated.test.ts`.
