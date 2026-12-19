/** Is the cursor inside a string that holds CSS class names? `className="…"`, `clsx("…")`, `` className={`…`} ``. */
import type { SyntaxNode, Tree } from "@lezer/common";

const ATTRIBUTE = /^(?:class|className|\w*ClassName|\w*Class)$/;
/** Helpers that join class names. In `cva` and `tv` every string is a class, object values included. */
const HELPER = /^(?:clsx|cn|cx|cc|ctl|classnames|classNames|twMerge|twJoin|cva|tv|\w+\.(?:cx|cn|clsx))$/;
const VARIANTS = /^(?:cva|tv)$/;
/** Nodes a class string can sit under on its way up to the attribute or the helper call. */
const THROUGH = new Set([
  "ArrayExpression",
  "ConditionalExpression",
  "BinaryExpression",
  "ParenthesizedExpression",
  "JSXEscape",
  "ObjectExpression",
  "Property",
  "SpreadElement",
  "TemplateString",
  "Interpolation",
  "ArgList",
]);

/** Whether the cursor can be in a string at all, which a keystroke in plain code answers without reading the text. */
export const nearString = (tree: Tree, pos: number) => ["String", "TemplateString", "JSXAttributeValue"].includes(tree.resolveInner(pos, -1).name);

/** The string node the cursor is in, not at its edges. */
function stringAt(tree: Tree, doc: string, pos: number) {
  const node = tree.resolveInner(pos, -1);
  if (!["String", "TemplateString", "JSXAttributeValue"].includes(node.name)) return;
  const quote = doc[node.from];
  const closed = node.to - node.from > 1 && doc[node.to - 1] === quote;
  return pos > node.from && (closed ? pos < node.to : pos <= node.to) ? node : undefined;
}

export function inClassString(tree: Tree, doc: string, pos: number) {
  const string = stringAt(tree, doc, pos);
  if (!string) return false;
  let child: SyntaxNode = string;
  /** Came up through the value of an object property. */
  let value = false;
  for (let node = string.parent; node; child = node, node = node.parent) {
    if (node.name === "JSXAttribute") {
      const name = node.firstChild && doc.slice(node.firstChild.from, node.firstChild.to);
      return !!name && ATTRIBUTE.test(name);
    }
    if (node.name === "CallExpression") {
      const callee = node.firstChild && doc.slice(node.firstChild.from, node.firstChild.to);
      if (!callee || !HELPER.test(callee)) return false;
      return !value || VARIANTS.test(callee.split(".").pop()!);
    }
    if (node.name === "Property" && (node.firstChild?.from ?? -1) !== child.from) value = true;
    if (!THROUGH.has(node.name)) return false;
  }
  return false;
}
