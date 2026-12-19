/** Calls that return a Promise and are left as a statement: not awaited, handled, returned, assigned or voided. */
import ts from "typescript";
import type { Problem } from "./problems.ts";

/** Code of these warnings; the editor adds its quick fixes to it. */
export const FLOATING = 90100;
/** Code of `await` on a value that is no Promise. */
export const NEEDLESS = 90101;

/** A type with a callable `then`, in any part of a union. */
function thenable(checker: ts.TypeChecker, type: ts.Type, at: ts.Node): boolean {
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
  if (type.isUnion()) return type.types.some((t) => thenable(checker, t, at));
  const then = type.getProperty("then");
  return !!then && checker.getTypeOfSymbolAtLocation(then, at).getCallSignatures().length > 0;
}

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) ? unwrap(node.expression) : node;

/** `p.catch(f)` and `p.then(a, b)` handle a rejection; so does a chain ending in one. */
function handled(call: ts.CallExpression): boolean {
  const callee = unwrap(call.expression);
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const name = callee.name.text;
  return (name === "catch" && call.arguments.length > 0) || (name === "then" && call.arguments.length > 1);
}

/** Whether `await` may be written where the statement is. */
function canAwait(statement: ts.Node, source: ts.SourceFile, topLevel: boolean): boolean {
  for (let node = statement.parent; node; node = node.parent) {
    if (ts.isFunctionLike(node)) return !!(ts.getCombinedModifierFlags(node as ts.Declaration) & ts.ModifierFlags.Async);
    if (ts.isClassStaticBlockDeclaration(node)) return false;
  }
  return topLevel || ts.isExternalModule(source);
}

export function floating(service: ts.LanguageService, path: string, topLevel: boolean): Problem[] {
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  if (!program || !source) return [];
  const checker = program.getTypeChecker();
  const found: Problem[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node)) {
      const type = checker.getTypeAtLocation(node.expression);
      const unsure = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never | ts.TypeFlags.Instantiable;
      const parts = type.isUnion() ? type.types : [type];
      if (!parts.some((t) => t.flags & unsure) && !thenable(checker, type, node)) {
        found.push({ from: node.getStart(source), to: node.end, error: false, code: NEEDLESS, message: "'await' has no effect: this value is not a Promise" });
      }
    }
    if (ts.isExpressionStatement(node)) {
      const call = unwrap(node.expression);
      if (ts.isCallExpression(call) && !handled(call) && thenable(checker, checker.getTypeAtLocation(call), call)) {
        const from = call.getStart(source);
        found.push({
          from,
          to: call.end,
          error: false,
          code: FLOATING,
          message: "Promise returned is ignored: add await, handle it with .catch, or mark it with void",
          canAwait: canAwait(node, source, topLevel),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
