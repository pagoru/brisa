/**
 * What WebStorm's colors say about each name and keyword, from TypeScript's own parser and types.
 * It also repairs what the editor's grammar cannot parse, such as generic signatures in interfaces.
 */
import ts from "typescript";
import { check } from "./interrupt.ts";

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

export type Color = { from: number; to: number; kind: Kind };

const TYPES = ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias |
  ts.SymbolFlags.Enum | ts.SymbolFlags.Module;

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

function memberKind(checker: ts.TypeChecker, node: ts.Identifier | ts.PrivateIdentifier): Kind {
  const parent = node.parent;
  let symbol = checker.getSymbolAtLocation(node);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  const method = ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) ||
    !!symbol && !!(symbol.flags & (ts.SymbolFlags.Method | ts.SymbolFlags.Function));
  const assigned = (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node && isLiteralFunction(parent.initializer);
  if (method || assigned || isCalled(node)) return isStatic(declared) ? "staticFunction" : "function";
  if (symbol && symbol.flags & TYPES) return "className";
  return isStatic(declared) ? "staticProperty" : "property";
}

function nameKind(checker: ts.TypeChecker, node: ts.Identifier | ts.PrivateIdentifier): Kind {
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
  if (symbol.flags & ts.SymbolFlags.Function) return "function";
  const declared = symbol.valueDeclaration;
  // A class or `declare var Map: MapConstructor` reads as a type.
  if (symbol.flags & TYPES) return "className";
  if (!declared) return "text";

  const declaration = ts.isVariableDeclaration(node.parent) && node.parent.name === node;
  if (declaration && node.parent.type && callableType(checker, node.parent.type)) return "function";
  // Also one that holds a function.
  if (ts.isParameter(declared)) return "parameter";
  if (!ts.isVariableDeclaration(declared) && !ts.isBindingElement(declared)) return "text";
  const callable = holdsFunction(checker, symbol, declared);
  // Elsewhere a variable that is passed around keeps the color of a variable.
  if (callable && (imported || declaration || isCalled(node) || ts.isBindingElement(node.parent))) return "function";
  return imported || isGlobal(declared) ? "global" : "variable";
}

export function colors(service: ts.LanguageService, path: string): Color[] {
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  if (!program || !source) return [];
  const checker = program.getTypeChecker();
  const found: Color[] = [];

  let seen = 0;
  const visit = (node: ts.Node): void => {
    // A key was pressed: the editor needs the service, and asks again later.
    if (++seen % 64 === 0) check();
    // Comments are the editor's, and so are the names of JSX tags and attributes.
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (ts.isJsxOpeningLikeElement(node)) return void visit(node.attributes);
    if (ts.isJsxClosingElement(node)) return;
    if (ts.isJsxAttribute(node)) return void (node.initializer && visit(node.initializer));

    let kind: Kind | undefined;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) kind = nameKind(checker, node);
    else if (node.kind >= ts.SyntaxKind.FirstKeyword && node.kind <= ts.SyntaxKind.LastKeyword) kind = "keyword";
    else return void node.getChildren(source).forEach(visit);

    const from = node.getStart(source);
    if (node.end > from) found.push({ from, to: node.end, kind });
  };
  visit(source);
  return found;
}
