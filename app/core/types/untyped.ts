/** Auto-import of a library that has no types installed, for which TypeScript offers no import. */
import ts from "typescript";
import { addImport } from "./pasteImport.ts";

/** The names that a library is imported by default as. */
const DEFAULTS: Record<string, string> = { React: "react", ReactDOM: "react-dom" };

/** Whether the file already imports or declares `name` at its top. */
function taken(file: ts.SourceFile, name: string) {
  const is = (node?: ts.Node) => !!node && ts.isIdentifier(node) && node.text === name;
  return file.statements.some((s) => {
    if (ts.isImportDeclaration(s)) {
      const named = s.importClause?.namedBindings;
      return is(s.importClause?.name) || !!named && (ts.isNamespaceImport(named) ? is(named.name) : named.elements.some((e) => is(e.name)));
    }
    if (ts.isImportEqualsDeclaration(s)) return is(s.name);
    if (ts.isVariableStatement(s)) return s.declarationList.declarations.some((d) => is(d.name));
    return (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && is(s.name);
  });
}

/**
 * The default imports to offer for the name being typed, besides what TypeScript `found`: of a library that the
 * project lists, when no import of that name is offered and the file does not have it.
 */
export function untypedImports(file: ts.SourceFile, offset: number, libraries: Set<string>, found: { name: string; source?: string }[]) {
  const typed = /[\w$]*$/.exec(file.text.slice(0, offset))![0];
  // Not a member: `window.React`.
  if (!typed || /(^|[^.])\.\s*$/.test(file.text.slice(0, offset - typed.length))) return [];
  return Object.entries(DEFAULTS)
    .filter(([name, spec]) => name.startsWith(typed) && libraries.has(spec) && !taken(file, name) && !found.some((e) => e.name === name && e.source))
    .map(([name, source]) => ({ name, source }));
}

/** The edit that adds such an import. */
export function untypedEdit(path: string, text: string, name: string, spec: string) {
  if (DEFAULTS[name] !== spec) return null;
  return addImport(ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true), spec, name, "default");
}
