/**
 * Colors WebStorm gives JavaScript and TypeScript that the grammar's tags cannot express.
 * These show at once; what needs types arrives later from `core/types/colors.ts`.
 */
import type { syntaxTree } from "@codemirror/language";
import { parseRegex, type Kind as RegexKind } from "./regex";

type Tree = ReturnType<typeof syntaxTree>;

export type Token = {
  from: number;
  to: number;
  kind: "keyword" | "function" | "typeParameter" | "meta" | "doc" | "docTag" | "url" | `regex-${RegexKind}`;
};

const PRIMITIVES = new Set(
  ["any", "bigint", "boolean", "never", "number", "object", "string", "symbol", "undefined", "unknown"],
);

export function jsTokens(tree: Tree, slice: (from: number, to: number) => string): Token[] {
  const tokens: Token[] = [];
  const functions = new Set<string>();
  const called = new Set<string>();
  const references: { from: number; to: number; name: string }[] = [];
  const typeNames: typeof references = [];
  /** Each type parameter and where it can be used. */
  const parameters: { name: string; from: number; to: number }[] = [];

  tree.iterate({
    enter: (node) => {
      const { name, from, to } = node;
      if (name === "BlockComment" || name === "LineComment") {
        const text = slice(from, to);
        // WebStorm underlines addresses in comments.
        for (const url of text.matchAll(/https?:\/\/[^\s"'<>)\]}]*[^\s"'<>)\]}.,:;]/g)) {
          tokens.push({ from: from + url.index, to: from + url.index + url[0].length, kind: "url" });
        }
        if (!text.startsWith("/**")) return;
        tokens.push({ from, to, kind: "doc" });
        for (const tag of text.matchAll(/(?<=[\s*{])@\w+/g)) {
          tokens.push({ from: from + tag.index, to: from + tag.index + tag[0].length, kind: "docTag" });
        }
      } else if (name === "RegExp") {
        for (const part of parseRegex(slice(from, to)).tokens) {
          tokens.push({ from: from + part.from, to: from + part.to, kind: `regex-${part.kind}` });
        }
      } else if (name === "TypeName") {
        const text = slice(from, to);
        if (PRIMITIVES.has(text)) tokens.push({ from, to, kind: "keyword" });
        else typeNames.push({ from, to, name: text });
      } else if (name === "TypeDefinition" && node.node.parent?.name === "TypeParamList") {
        const scope = node.node.parent.parent!;
        parameters.push({ name: slice(from, to), from: scope.from, to: scope.to });
        tokens.push({ from, to, kind: "typeParameter" });
      } else if (name === "Decorator") {
        const call = slice(from, to).indexOf("(");
        tokens.push({ from, to: call < 0 ? to : from + call, kind: "meta" });
      } else if (name === "VariableDefinition") {
        const parent = node.node.parent?.name;
        const text = slice(from, to);
        if (parent === "FunctionDeclaration") {
          functions.add(text);
        } else if (parent === "VariableDeclaration") {
          const next = node.node.nextSibling;
          const typed = next?.name === "TypeAnnotation" ? next : null;
          const equals = typed ? typed.nextSibling : next;
          const value = equals?.name === "Equals" ? equals.nextSibling?.name : undefined;
          const signature = typed?.lastChild?.name === "FunctionSignature";
          if (value === "ArrowFunction" || value === "FunctionExpression" || signature) {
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
  for (const { from, to, name } of typeNames) {
    if (parameters.some((p) => p.name === name && from >= p.from && to <= p.to)) {
      tokens.push({ from, to, kind: "typeParameter" });
    }
  }
  return tokens.sort((a, b) => a.from - b.from || a.to - b.to);
}
