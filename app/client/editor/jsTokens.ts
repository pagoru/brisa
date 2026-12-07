/**
 * Colors WebStorm gives JavaScript and TypeScript that the grammar's tags cannot express:
 * they depend on a name's text or on how the file declares it.
 * Imports and the other variables that hold a function need types: `core/types/colors.ts`.
 */
import type { syntaxTree } from "@codemirror/language";

type Tree = ReturnType<typeof syntaxTree>;

export type Token = { from: number; to: number; kind: "keyword" | "function" | "doc" };

const PRIMITIVES = new Set(
  ["any", "bigint", "boolean", "never", "number", "object", "string", "symbol", "undefined", "unknown"],
);

export function jsTokens(tree: Tree, slice: (from: number, to: number) => string): Token[] {
  const tokens: Token[] = [];
  const functions = new Set<string>();
  const called = new Set<string>();
  const references: { from: number; to: number; name: string }[] = [];

  tree.iterate({
    enter: (node) => {
      const { name, from, to } = node;
      if (name === "BlockComment") {
        if (slice(from, from + 3) === "/**") tokens.push({ from, to, kind: "doc" });
      } else if (name === "TypeName") {
        if (PRIMITIVES.has(slice(from, to))) tokens.push({ from, to, kind: "keyword" });
      } else if (name === "VariableDefinition") {
        const parent = node.node.parent?.name;
        const text = slice(from, to);
        if (parent === "FunctionDeclaration") {
          functions.add(text);
        } else if (parent === "VariableDeclaration") {
          const equals = node.node.nextSibling?.type.name === "TypeAnnotation"
            ? node.node.nextSibling.nextSibling
            : node.node.nextSibling;
          const value = equals?.name === "Equals" ? equals.nextSibling?.name : undefined;
          if (value === "ArrowFunction" || value === "FunctionExpression") {
            functions.add(text);
            tokens.push({ from, to, kind: "function" });
          }
        }
      } else if (name === "VariableName") {
        const text = slice(from, to);
        if (text === "undefined") return void tokens.push({ from, to, kind: "keyword" });
        references.push({ from, to, name: text });
        const parent = node.node.parent;
        if (parent?.name === "CallExpression" && parent.firstChild?.from === from) called.add(text);
      }
    },
  });

  for (const { from, to, name } of references) {
    if (functions.has(name) && called.has(name)) tokens.push({ from, to, kind: "function" });
  }
  return tokens.sort((a, b) => a.from - b.from);
}
