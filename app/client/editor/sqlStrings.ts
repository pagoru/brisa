/** Finds the SQL in the strings of a TypeScript, JavaScript, PHP or Rust syntax tree. */
import type { SyntaxNode, Tree } from "@lezer/common";
import { HOLE, isSql, type SqlKind, sqlTokens, startsSql } from "./sqlText";

export type Host = "js" | "php" | "rust";
export type SqlMark = { from: number; to: number; kind: SqlKind };
type Slice = (from: number, to: number) => string;

export function sqlHost(path: string): Host | undefined {
  if (/\.[cm]?[jt]sx?$/i.test(path)) return "js";
  if (/\.(php\d?|phtml|inc|module|install|theme|profile|engine)$/i.test(path)) return "php";
  return /\.rs$/i.test(path) ? "rust" : undefined;
}

const STRINGS = new Set(["String", "TemplateString", "HeredocString", "RawString"]);
/** A longer string is data, not a statement to read. */
const LONGEST = 100_000;

const fill = (text: string) => HOLE.repeat(text.length);
/** An escaped quote is a quote for SQL, an escaped backslash its own escape, and `\n` a space. */
const unescape = (text: string) =>
  text.replace(/\\([\s\S])/g, (_, char: string) => " " + (/['"`\\]/.test(char) ? char : " "));
const HEREDOC_VALUES = /\{\$[^}]*\}|\$\{[^}]*\}|\$[a-z_]\w*(?:\[[^\]\n]*\]|->\w+)?/gi;

/** What SQL sees of a string, without its quotes and as long as in the file, so places match. */
function contentOf(node: SyntaxNode, slice: Slice, host: Host) {
  if (node.to - node.from > LONGEST) return undefined;
  const whole = slice(node.from, node.to);
  const heredoc = node.name === "HeredocString";
  const open = (heredoc ? /^<<<[^\n]*\n/ : /^[bc]?r?#*["'`]/i).exec(whole)?.[0].length;
  if (open === undefined) return undefined;
  const close = (heredoc ? /\n[ \t]*\w+$/ : /["'`]#*$/).exec(whole.slice(open))?.[0].length ?? 0;
  const from = node.from + open;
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
  return { from, to, text: raw ? text : unescape(text) };
}

/** The colors of the SQL in the strings that touch `from`..`to`. Interpolations have none. */
export function sqlMarks(tree: Tree, slice: Slice, host: Host, from = 0, to = tree.length): SqlMark[] {
  const marks: SqlMark[] = [];
  tree.iterate({
    from,
    to,
    enter: (ref) => {
      if (!STRINGS.has(ref.name)) return;
      const content = contentOf(ref.node, slice, host);
      if (!content || !isSql(content.text)) return;
      for (const token of sqlTokens(content.text)) {
        // SQL's own strings keep the color they are in.
        if (token.kind === "string") continue;
        for (const part of content.text.slice(token.from, token.to).matchAll(/[^\u00a4]+/g)) {
          const start = content.from + token.from + part.index;
          marks.push({ from: start, to: start + part[0].length, kind: token.kind });
        }
      }
      return false;
    },
  });
  return marks;
}

/** The SQL word being typed at `pos`; `undefined` where SQL has no keywords to offer. */
export function sqlWordAt(tree: Tree, slice: Slice, host: Host, pos: number): { from: number; word: string; lower: boolean } | undefined {
  let node: SyntaxNode | null = tree.resolveInner(pos, -1);
  while (node && !STRINGS.has(node.name)) {
    if (/Interpolation/.test(node.name)) return undefined;
    node = node.parent;
  }
  const content = node && contentOf(node, slice, host);
  if (!content || pos < content.from || pos > content.to) return undefined;
  if (!isSql(content.text) && !startsSql(content.text)) return undefined;
  const at = pos - content.from;
  const word = /[a-z_]*$/i.exec(content.text.slice(0, at))![0];
  const before = content.text[at - word.length - 1] ?? "";
  if (/[\w.:@$%{\u00a4]/.test(before)) return undefined;
  const inside = sqlTokens(content.text).find((token) =>
    token.from < at && (token.to > at || (token.to === at && (token.kind === "comment" || token.to === content.text.length))));
  if (inside && (inside.kind === "comment" || inside.kind === "string" || /^["`]/.test(content.text.slice(inside.from)))) return undefined;
  const first = /[a-z]+/i.exec(content.text)![0];
  return { from: pos - word.length, word, lower: word ? word === word.toLowerCase() : first === first.toLowerCase() };
}
