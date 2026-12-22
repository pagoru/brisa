/**
 * What WebStorm's colors say about each name and keyword, from TypeScript's own parser and types.
 * It also repairs what the editor's grammar cannot parse, such as generic signatures in interfaces.
 */
import ts from "typescript";

export type Kind =
  | "keyword"
  | "function"
  | "staticFunction"
  | "global"
  | "property"
  | "staticProperty"
  | "typeParameter"
  | "meta"
  // These look like plain text unless a color scheme says otherwise.
  | "className"
  | "variable"
  | "parameter"
  | "text";

/** What a name is besides its kind, for color schemes: they change nothing by themselves. Named as in schemes/scheme.ts. */
export type Role =
  | "namespace" | "abstractClass" | "interface" | "enum" | "typeAlias" | "primitive"
  | "call" | "method" | "staticMethod" | "staticField" | "enumMember" | "constant"
  | "reassignedVariable" | "reassignedParameter";

/** `roles` goes from the widest to the narrowest. */
export type Color = { from: number; to: number; kind: Kind; roles?: Role[] };
type Found = Kind | [Kind, ...Role[]];

/** Keywords that name a type. `void` is also an operator. */
const PRIMITIVES = new Set([
  ts.SyntaxKind.AnyKeyword, ts.SyntaxKind.BigIntKeyword, ts.SyntaxKind.BooleanKeyword, ts.SyntaxKind.NeverKeyword, ts.SyntaxKind.NumberKeyword,
  ts.SyntaxKind.ObjectKeyword, ts.SyntaxKind.StringKeyword, ts.SyntaxKind.SymbolKeyword, ts.SyntaxKind.UndefinedKeyword, ts.SyntaxKind.UnknownKeyword,
]);
const isPrimitive = (node: ts.Node) =>
  PRIMITIVES.has(node.kind) || (node.kind === ts.SyntaxKind.VoidKeyword && !ts.isVoidExpression(node.parent));

const TYPES = ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias |
  ts.SymbolFlags.Enum | ts.SymbolFlags.Module;

/** What kind of type a symbol of `TYPES` is. */
function typeKind({ flags, declarations }: ts.Symbol): Found {
  if (flags & ts.SymbolFlags.Class) {
    const abstract = declarations?.some((it) => ts.isClassDeclaration(it) && ts.getCombinedModifierFlags(it) & ts.ModifierFlags.Abstract);
    return abstract ? ["className", "abstractClass"] : "className";
  }
  if (flags & ts.SymbolFlags.Enum) return ["className", "enum"];
  // `interface Map` with `declare var Map: MapConstructor` is used as a class.
  if (flags & ts.SymbolFlags.Variable) return "className";
  if (flags & ts.SymbolFlags.Interface) return ["className", "interface"];
  return ["className", flags & ts.SymbolFlags.TypeAlias ? "typeAlias" : "namespace"];
}

/** A plain value: `1`, `-1`, `"a"`, `true`. */
function isLiteral(node: ts.Expression | undefined): boolean {
  if (!node) return false;
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return isLiteral(node.expression);
  if (ts.isPrefixUnaryExpression(node)) return ts.isNumericLiteral(node.operand);
  return ts.isLiteralExpression(node) || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword;
}

/** A `const` of the module, or a `static readonly` member, with a plain value. */
function isConstant(declared: ts.Declaration | undefined): boolean {
  if (!declared) return false;
  if (ts.isPropertyDeclaration(declared)) {
    const flags = ts.getCombinedModifierFlags(declared);
    return !!(flags & ts.ModifierFlags.Static && flags & ts.ModifierFlags.Readonly) && isLiteral(declared.initializer);
  }
  return ts.isVariableDeclaration(declared) && !!(ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const) && isLiteral(declared.initializer) &&
    ts.isVariableStatement(declared.parent.parent) && (ts.isSourceFile(declared.parent.parent.parent) || ts.isModuleBlock(declared.parent.parent.parent));
}

/** `x = 1`, `x += 1`, `x++`. */
function isWritten(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isBinaryExpression(parent)) return parent.left === node && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
  return (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken);
}

const isLiteralFunction = (node: ts.Node | undefined) =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** A written type that can only be called, through conditions: `A extends B ? Selector : Legacy`. */
function callableType(checker: ts.TypeChecker, node: ts.TypeNode): boolean {
  if (ts.isFunctionTypeNode(node)) return true;
  if (ts.isParenthesizedTypeNode(node)) return callableType(checker, node.type);
  if (!ts.isConditionalTypeNode(node)) return false;
  return [node.trueType, node.falseType].every((branch) =>
    callableType(checker, branch) || checker.getTypeFromTypeNode(branch).getCallSignatures().length > 0
  );
}

/** WebStorm calls a variable a function when its type is written as one, not just callable. */
function holdsFunction(checker: ts.TypeChecker, symbol: ts.Symbol, declared: ts.Declaration): boolean {
  if (ts.isVariableDeclaration(declared)) {
    if (isLiteralFunction(declared.initializer)) return true;
    if (declared.type) return ts.isFunctionTypeNode(declared.type);
  } else if (!ts.isBindingElement(declared)) return false;
  const type = checker.getTypeOfSymbolAtLocation(symbol, declared);
  return type.getCallSignatures().length > 0 && !(type.symbol?.flags! & ts.SymbolFlags.Interface);
}

/** Exported variables, and those of the global scope like `console`. */
function isGlobal(declared: ts.Declaration): boolean {
  if (!ts.isVariableDeclaration(declared)) return false;
  const statement = declared.parent.parent;
  if (!ts.isVariableStatement(statement)) return false;
  if (ts.getCombinedModifierFlags(declared) & ts.ModifierFlags.Export) return true;
  const source = declared.getSourceFile();
  if (ts.isSourceFile(statement.parent)) return !ts.isExternalModule(source);
  // `declare global { ... }`
  return ts.isModuleBlock(statement.parent) && !!(statement.parent.parent.flags & ts.NodeFlags.GlobalAugmentation);
}

const isStatic = (declared: ts.Declaration | undefined) =>
  !!declared && (ts.isEnumMember(declared) || !!(ts.getCombinedModifierFlags(declared) & ts.ModifierFlags.Static));

const isCalled = (node: ts.Node): boolean => {
  const parent = node.parent;
  if (ts.isCallExpression(parent)) return parent.expression === node;
  return ts.isPropertyAccessExpression(parent) && parent.name === node && isCalled(parent);
};

/** Names after a dot or before a colon. */
function isMember(node: ts.Identifier | ts.PrivateIdentifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return (ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodSignature(parent) ||
    ts.isMethodDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isEnumMember(parent) ||
    ts.isShorthandPropertyAssignment(parent) || ts.isGetAccessor(parent) || ts.isSetAccessor(parent)) &&
    parent.name === node;
}

function isDecorator(node: ts.Node): boolean {
  let at = node;
  while (ts.isPropertyAccessExpression(at.parent) || ts.isCallExpression(at.parent) && at.parent.expression === at) {
    at = at.parent;
  }
  return ts.isDecorator(at.parent);
}

function memberKind(checker: ts.TypeChecker, node: ts.Identifier | ts.PrivateIdentifier): Found {
  const parent = node.parent;
  let symbol = checker.getSymbolAtLocation(node);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  const method = ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) ||
    !!symbol && !!(symbol.flags & (ts.SymbolFlags.Method | ts.SymbolFlags.Function));
  const assigned = (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node && isLiteralFunction(parent.initializer);
  if (method || assigned || isCalled(node)) {
    // `namespace.run()` is a function, not a method.
    if (symbol && symbol.flags & ts.SymbolFlags.Function) return isCalled(node) ? ["function", "call"] : "function";
    return isStatic(declared) ? ["staticFunction", "method", "staticMethod"] : ["function", "method"];
  }
  if (symbol && symbol.flags & TYPES) return typeKind(symbol);
  if (!isStatic(declared)) return "property";
  if (ts.isEnumMember(declared!)) return ["staticProperty", "staticField", "enumMember"];
  return isConstant(declared) ? ["staticProperty", "staticField", "constant"] : ["staticProperty", "staticField"];
}

function nameKind(checker: ts.TypeChecker, node: ts.Identifier | ts.PrivateIdentifier): Found {
  if (node.text === "undefined") return "keyword";
  if (isDecorator(node)) return "meta";
  if (isMember(node) && !ts.isShorthandPropertyAssignment(node.parent)) return memberKind(checker, node);

  let symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  if (!symbol) return "text";
  if (symbol.flags & ts.SymbolFlags.TypeParameter) return "typeParameter";
  const imported = !!(symbol.flags & ts.SymbolFlags.Alias);
  if (imported) symbol = checker.getAliasedSymbol(symbol);
  const callee: Found = isCalled(node) ? ["function", "call"] : "function";
  if (symbol.flags & ts.SymbolFlags.Function) return callee;
  const declared = symbol.valueDeclaration;
  // A class or `declare var Map: MapConstructor` reads as a type.
  if (symbol.flags & TYPES) return typeKind(symbol);
  if (!declared) return "text";

  const declaration = ts.isVariableDeclaration(node.parent) && node.parent.name === node;
  if (declaration && node.parent.type && callableType(checker, node.parent.type)) return "function";
  // Also one that holds a function.
  if (ts.isParameter(declared)) return "parameter";
  if (!ts.isVariableDeclaration(declared) && !ts.isBindingElement(declared)) return "text";
  const callable = holdsFunction(checker, symbol, declared);
  // Elsewhere a variable that is passed around keeps the color of a variable.
  if (callable && (imported || declaration || isCalled(node) || ts.isBindingElement(node.parent))) return callee;
  const kind = imported || isGlobal(declared) ? "global" : "variable";
  return isConstant(declared) ? [kind, "constant"] : kind;
}

export function colors(service: ts.LanguageService, path: string, check: () => void = () => {}): Color[] {
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  if (!program || !source) return [];
  const checker = program.getTypeChecker();
  const found: Color[] = [];
  /** Uses of each variable and parameter, and how many of them give it another value. */
  const uses = new Map<ts.Declaration, { writes: number; colors: Color[] }>();

  let seen = 0;
  const visit = (node: ts.Node): void => {
    // A key was pressed: the editor needs the service, and asks again later.
    if (++seen % 64 === 0) check();
    // Comments are the editor's, and so are the names of JSX tags and attributes.
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (ts.isJsxOpeningLikeElement(node)) return void visit(node.attributes);
    if (ts.isJsxClosingElement(node)) return;
    if (ts.isJsxAttribute(node)) return void (node.initializer && visit(node.initializer));

    let kind: Found | undefined;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) kind = nameKind(checker, node);
    else if (node.kind >= ts.SyntaxKind.FirstKeyword && node.kind <= ts.SyntaxKind.LastKeyword) {
      kind = isPrimitive(node) ? ["keyword", "primitive"] : "keyword";
    }
    else return void node.getChildren(source).forEach(visit);

    const from = node.getStart(source);
    if (node.end <= from) return;
    const [first, ...roles] = typeof kind === "string" ? [kind] : kind;
    const color: Color = { from, to: node.end, kind: first, ...(roles.length ? { roles } : {}) };
    found.push(color);
    if (first !== "variable" && first !== "parameter") return;
    const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (!symbol?.valueDeclaration) return;
    const use = uses.get(symbol.valueDeclaration) ?? { writes: 0, colors: [] };
    uses.set(symbol.valueDeclaration, use);
    use.colors.push(color);
    if (isWritten(node)) use.writes++;
  };
  visit(source);
  for (const [declared, { writes, colors }] of uses) {
    // `let x; x = 1;` only starts it.
    const starts = ts.isVariableDeclaration(declared) && !declared.initializer ? 1 : 0;
    if (writes > starts) for (const it of colors) it.roles = [it.kind === "parameter" ? "reassignedParameter" : "reassignedVariable"];
  }
  return found;
}
