/** What type each unquoted YAML value is. The grammar calls them all text. */
import type { syntaxTree } from "@codemirror/language";

type Tree = ReturnType<typeof syntaxTree>;

export type Type = "string" | "number" | "boolean" | "null";

/** The YAML 1.2 core schema, so `yes` and `on` are text. */
export function typeOf(value: string): Type {
  if (/^(?:null|Null|NULL|~)$/.test(value)) return "null";
  if (/^(?:true|True|TRUE|false|False|FALSE)$/.test(value)) return "boolean";
  const number = /^(?:[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?|0o[0-7]+|0x[\da-fA-F]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
  return number.test(value) ? "number" : "string";
}

/** The values between two positions. Keys and quoted text already have their color. */
export function yamlTokens(tree: Tree, slice: (from: number, to: number) => string, start = 0, end = tree.length) {
  const tokens: { from: number; to: number; type: Type }[] = [];
  tree.iterate({
    from: start,
    to: end,
    enter: ({ name, from, to, node }) => {
      if (name === "BlockLiteralContent") tokens.push({ from, to, type: "string" });
      if (name !== "Literal" || node.parent?.name === "Key") return;
      const tag = node.parent?.name === "Tagged" ? node.parent.firstChild! : null;
      const forced = tag && slice(tag.from, tag.to) === "!!str";
      tokens.push({ from, to, type: forced ? "string" : typeOf(slice(from, to)) });
    },
  });
  return tokens;
}
