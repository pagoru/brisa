# Try without catch

In TypeScript and JavaScript (Deno and Node projects) a `try` that has a `finally` but no `catch` gets a yellow warning on the `try` keyword, as its errors go on unhandled. A `try` with neither is already a syntax error, so it gets no second message.

## Quick fix

Add catch: writes a `catch (error)` between the `try` block and the `finally`. It throws the error again, so the code still does the same. That line is selected, to type the real handling over it.

## Setting

Settings > Languages > TypeScript > Warn on try without catch (`languages.typescript.tryWithoutCatch`, on by default). It applies from the next check of a file.

## Notes

The check reads only the syntax tree, no types. Warnings show in the Problems card like other warnings (see [problems.md](problems.md)). The version text in `fingerprint()` of `app/core/types/main.ts` must change when a check like this is added, or files in the [problems cache](problems-cache.md) keep their old results.

Code: `app/core/types/tryCatch.ts`, wired in `problems.ts`; quick fix in `app/client/editor/tryCatch.ts`. Tests: `app/client/editor/tryCatch.test.ts`. Related: [floating-promises.md](floating-promises.md).
