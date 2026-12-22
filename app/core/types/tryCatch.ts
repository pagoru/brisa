/** `try` with a `finally` but no `catch`: the error goes on unhandled. Read from the syntax alone, no types. */
import ts from "typescript";
import type { Problem } from "./problems.ts";

/** Code of these warnings; the editor adds its quick fix to it. */
export const NO_CATCH = 90102;

export function withoutCatch(source: ts.SourceFile): Problem[] {
  const found: Problem[] = [];
  const visit = (node: ts.Node): void => {
    // With neither catch nor finally the parser makes up a `finally` and reports the syntax error itself.
    if (ts.isTryStatement(node) && !node.catchClause && node.finallyBlock &&
      /\bfinally\b/.test(source.text.slice(node.tryBlock.end, node.finallyBlock.getStart(source)))) {
      const from = node.getStart(source);
      found.push({
        from,
        to: from + "try".length,
        error: false,
        code: NO_CATCH,
        message: "'try' has no 'catch': an error thrown here is not handled",
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
