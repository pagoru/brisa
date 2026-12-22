/** The strings of a TypeScript, JavaScript, PHP or Rust syntax tree, for the languages written inside them. */
import type { SyntaxNode, Tree } from "@lezer/common";

export type Host = "js" | "php" | "rust";
export type Slice = (from: number, to: number) => string;

/** Stands for code put into the string, such as `${id}`: part of a name, whatever it is. */
export const HOLE = "\u00a4";

export function hostOf(path: string): Host | undefined {
  if (/\.[cm]?[jt]sx?$/i.test(path)) return "js";
  if (/\.(php\d?|phtml|inc|module|install|theme|profile|engine)$/i.test(path)) return "php";
  return /\.rs$/i.test(path) ? "rust" : undefined;
}

export const STRINGS = new Set(["String", "TemplateString", "HeredocString", "RawString"]);
/** A longer string is data, not something to read. */
const LONGEST = 100_000;

export const fill = (text: string) => HOLE.repeat(text.length);
const HEREDOC_VALUES = /\{\$[^}]*\}|\$\{[^}]*\}|\$[a-z_]\w*(?:\[[^\]\n]*\]|->\w+)?/gi;

export type Content = {
  from: number;
  to: number;
  /** As long as in the file, so places match: interpolations are holes, escapes are as written. */
  text: string;
  /** Backslashes are plain characters. */
  raw: boolean;
  /** The character that ends the string; none in a heredoc. */
  quote: string;
};

/** What is between the quotes of a string. */
export function contentOf(node: SyntaxNode, slice: Slice, host: Host): Content | undefined {
  if (node.to - node.from > LONGEST) return undefined;
  const whole = slice(node.from, node.to);
  const heredoc = node.name === "HeredocString";
  const open = (heredoc ? /^<<<[^\n]*\n/ : /^[bc]?r?#*["'`]/i).exec(whole)?.[0];
  if (open === undefined) return undefined;
  const close = (heredoc ? /\n[ \t]*\w+$/ : /["'`]#*$/).exec(whole.slice(open.length))?.[0].length ?? 0;
  const from = node.from + open.length;
  const to = node.to - close;
  let text = "";
  let at = from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name.startsWith("Escape") || child.from < at || child.to > to) continue;
    text += slice(at, child.from) + fill(slice(child.from, child.to));
    at = child.to;
  }
  text += slice(at, to);
  const raw = node.name === "RawString" || /^<<<[ \t]*'/.test(whole);
  if (heredoc && !raw) text = text.replace(HEREDOC_VALUES, fill);
  // The arguments of `format!`.
  if (host === "rust") text = text.replace(/\{[^{}\n]*\}/g, fill);
  return { from, to, text, raw, quote: heredoc ? "" : open.replace(/[^"'`]/g, "") };
}

/** The content of the string that `pos` is in; `undefined` in an interpolation. */
export function contentAt(tree: Tree, slice: Slice, host: Host, pos: number): Content | undefined {
  let node: SyntaxNode | null = tree.resolveInner(pos, -1);
  while (node && !STRINGS.has(node.name)) {
    // Right after the `}` is the string again.
    if (/Interpolation/.test(node.name) && node.to > pos) return undefined;
    node = node.parent;
  }
  const content = node && contentOf(node, slice, host);
  return content && pos >= content.from && pos <= content.to ? content : undefined;
}
