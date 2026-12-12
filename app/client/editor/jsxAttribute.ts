/** Is the cursor on an attribute name of a React component? There `key` completes to `key={}`. */
import type { Tree } from "@lezer/common";

const TAGS = new Set(["JSXOpenTag", "JSXSelfClosingTag"]);

export function componentAttribute(tree: Tree, doc: string, pos: number) {
  let node = tree.resolveInner(pos, -1);
  if (node.name === "JSXIdentifier" && node.parent?.name === "JSXAttribute") {
    // Only the name, not the value after `=`.
    if (node.parent.firstChild?.from !== node.from) return false;
    node = node.parent.parent!;
  } else if (!TAGS.has(node.name)) return false;
  if (!TAGS.has(node.name)) return false;
  const name = node.getChild("JSXIdentifier") ?? node.getChild("JSXMemberExpression");
  if (!name || name.to > pos) return false;
  const text = doc.slice(name.from, name.to);
  // `<Card>` and `<ui.Card>` are components; `<div>` and `<svg:rect>` are elements.
  return /^[A-Z]/.test(text) || text.includes(".");
}
