/** Names whose declaration carries a JSDoc `@deprecated` tag: the declaration itself and every use. */
import ts from "typescript";
import { check } from "./interrupt.ts";

export type Range = { from: number; to: number };

const isName = (node: ts.Node): node is ts.Identifier | ts.PrivateIdentifier =>
  ts.isIdentifier(node) || ts.isPrivateIdentifier(node);

const declares = (node: ts.Node) =>
  ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
  ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node) ||
  ts.isEnumMember(node) || ts.isModuleDeclaration(node) || ts.isMethodDeclaration(node) ||
  ts.isMethodSignature(node) || ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) ||
  ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isParameter(node);

export function deprecated(service: ts.LanguageService, path: string): Range[] {
  const source = service.getProgram()?.getSourceFile(path);
  if (!source) return [];
  const found = new Map<number, Range>();
  const add = (node: ts.Node) => {
    const from = node.getStart(source);
    if (node.end > from) found.set(from, { from, to: node.end });
  };

  // Uses and imports: the service reports them, overloads and aliases included.
  for (const d of service.getSuggestionDiagnostics(path)) {
    if (d.reportsDeprecated && d.start !== undefined && d.length) {
      found.set(d.start, { from: d.start, to: d.start + d.length });
    }
  }

  // Declarations are not reported as uses, so read their own tag.
  let seen = 0;
  const visit = (node: ts.Node): void => {
    if (++seen % 256 === 0) check();
    const name = (node as { name?: ts.Node }).name;
    if (name && isName(name) && declares(node) && ts.getJSDocDeprecatedTag(node)) add(name);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found.values()].sort((a, b) => a.from - b.from);
}
