/** Finds the SQL in the strings of a TypeScript, JavaScript, PHP or Rust syntax tree. */
import type { Tree } from "@lezer/common";
import { type Content, contentAt, contentOf, type Host, type Slice, STRINGS } from "./hostStrings";
import { isSql, type SqlKind, sqlTokens, startsSql } from "./sqlText";

export type SqlMark = { from: number; to: number; kind: SqlKind };

/** An escaped quote is a quote for SQL, an escaped backslash its own escape, and `\n` a space. */
const unescape = ({ text, raw }: Content) =>
  raw ? text : text.replace(/\\([\s\S])/g, (_, char: string) => " " + (/['"`\\]/.test(char) ? char : " "));

/** Whether a string is SQL, so nothing else colors it. */
export const holdsSql = (content: Content) => isSql(unescape(content));

/** The colors of the SQL in the strings that touch `from`..`to`. Interpolations have none. */
export function sqlMarks(tree: Tree, slice: Slice, host: Host, from = 0, to = tree.length): SqlMark[] {
  const marks: SqlMark[] = [];
  tree.iterate({
    from,
    to,
    enter: (ref) => {
      if (!STRINGS.has(ref.name)) return;
      const content = contentOf(ref.node, slice, host);
      const text = content && unescape(content);
      if (!content || !text || !isSql(text)) return;
      for (const token of sqlTokens(text)) {
        // SQL's own strings keep the color they are in.
        if (token.kind === "string") continue;
        for (const part of text.slice(token.from, token.to).matchAll(/[^\u00a4]+/g)) {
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
  const content = contentAt(tree, slice, host, pos);
  if (!content) return undefined;
  const text = unescape(content);
  if (!isSql(text) && !startsSql(text)) return undefined;
  const at = pos - content.from;
  const word = /[a-z_]*$/i.exec(text.slice(0, at))![0];
  const before = text[at - word.length - 1] ?? "";
  if (/[\w.:@$%{\u00a4]/.test(before)) return undefined;
  const inside = sqlTokens(text).find((token) =>
    token.from < at && (token.to > at || (token.to === at && (token.kind === "comment" || token.to === text.length))));
  if (inside && (inside.kind === "comment" || inside.kind === "string" || /^["`]/.test(text.slice(inside.from)))) return undefined;
  const first = /[a-z]+/i.exec(text)![0];
  return { from: pos - word.length, word, lower: word ? word === word.toLowerCase() : first === first.toLowerCase() };
}
