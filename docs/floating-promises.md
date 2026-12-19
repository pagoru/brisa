# Promise warnings

In TypeScript and JavaScript (Deno and Node projects) two yellow warnings, found with the type checker:

- **Ignored Promise:** a call that returns a Promise (or any thenable) used as a statement, without `await`, `return`, assignment, `void`, `.catch(f)` or `.then(a, b)`. `.then(a)` alone and `.finally(f)` still warn, as a rejection stays unhandled.
- **Needless await:** `await` on a value that is no Promise. Values typed `any`, `unknown` or generic are never flagged.

## Quick fixes

- Add await: only inside `async` functions, and at the top level of modules (always in Deno).
- Mark as ignored with void.
- Remove await (for the second warning).

## Setting

Settings > Languages > TypeScript > Warn on promise misuse (`languages.typescript.floatingPromises`, on by default). It applies from the next check of a file.

## Notes

Only expression statements that are calls, and `await` expressions, are typed, so the check is cheap. Warnings show in the Problems card like other warnings (see [problems.md](problems.md)).

Code: `app/core/types/floating.ts`, wired in `problems.ts`; quick fixes in `app/client/editor/typescript.ts`. Tests: `app/client/editor/floating.test.ts`.
