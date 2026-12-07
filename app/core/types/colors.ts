/** The colors only types can tell: what an imported name is, and which variables hold a function. */
import ts from "npm:typescript@5.9.3";

export type Color = { from: number; to: number; kind: "function" | "global" };

/** WebStorm calls a variable a function when its type is written as one, not just callable. */
function kindOf(checker: ts.TypeChecker, symbol: ts.Symbol): Color["kind"] | undefined {
  if (symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Method)) return "function";
  const declared = symbol.valueDeclaration;
  if (!declared || !ts.isVariableDeclaration(declared)) return;
  const initial = declared.initializer;
  if (initial && (ts.isArrowFunction(initial) || ts.isFunctionExpression(initial))) return "function";
  if (declared.type) return ts.isFunctionTypeNode(declared.type) ? "function" : "global";
  const type = checker.getTypeOfSymbolAtLocation(symbol, declared);
  const literal = type.getCallSignatures().length > 0 && !(type.symbol?.flags! & ts.SymbolFlags.Interface);
  return literal ? "function" : "global";
}

export function colors(service: ts.LanguageService, path: string): Color[] {
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  if (!program || !source) return [];
  const checker = program.getTypeChecker();
  const found: Color[] = [];
  const imports = new Map<ts.Symbol, Color["kind"] | undefined>();
  const add = (node: ts.Node, kind: Color["kind"] | undefined) => {
    if (kind) found.push({ from: node.getStart(source), to: node.end, kind });
  };

  const importKind = (symbol: ts.Symbol) => {
    if (!imports.has(symbol)) imports.set(symbol, kindOf(checker, checker.getAliasedSymbol(symbol)));
    return imports.get(symbol);
  };

  const visit = (node: ts.Node): void => {
    // A component in JSX keeps the tag color.
    if (ts.isJsxOpeningLikeElement(node)) return void ts.forEachChild(node.attributes, visit);
    if (ts.isJsxClosingElement(node)) return;
    if (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      if (!symbol) return;
      if (symbol.flags & ts.SymbolFlags.Alias) add(node, importKind(symbol));
      else if (
        (ts.isVariableDeclaration(node.parent) && node.parent.name === node) ||
        (ts.isCallExpression(node.parent) && node.parent.expression === node)
      ) {
        // Only declarations and calls: a variable passed around keeps the text color.
        if (kindOf(checker, symbol) === "function") add(node, "function");
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}
