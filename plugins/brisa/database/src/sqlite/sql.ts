/** Reads SQL as far as the diagram needs it: its words, names and brackets. */

export type Token = { kind: "word" | "name" | "text" | "sign"; /** As it is written. */ text: string; from: number; to: number };
const TOKEN = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\s+|('(?:[^']|'')*'?)|("(?:[^"]|"")*"?|`(?:[^`]|``)*`?|\[[^\]]*\]?)|([A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*|\d[\w.]*)|([\s\S])/g;
/** Without spaces and comments. */
export function tokens(sql: string): Token[] {
  const all: Token[] = [];
  for (const m of sql.matchAll(TOKEN)) {
    const kind = m[1] !== undefined ? "text" : m[2] !== undefined ? "name" : m[3] !== undefined ? "word" : m[4] !== undefined ? "sign" : undefined;
    if (kind) all.push({ kind, text: m[0], from: m.index, to: m.index + m[0].length });
  }
  return all;
}
/** A name without its quotes. */
export const bare = (text: string) => /^["`[]/.test(text) ? text.slice(1, -1).replaceAll(text[0] === "[" ? "]]" : text[0].repeat(2), text[0] === "[" ? "]" : text[0]) : text;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isName = (t: Token, name: string) => (t.kind === "word" || t.kind === "name") && same(bare(t.text), name);
export const mentions = (sql: string, name: string) => tokens(sql).some((t) => isName(t, name));
/** Puts something in place of a name, wherever it is one. */
export function swap(sql: string, name: string, to: string) {
  let out = "", at = 0;
  for (const t of tokens(sql)) if (isName(t, name)) out += sql.slice(at, t.from) + to, at = t.to;
  return out + sql.slice(at);
}

export type Part = {
  /** The column, or nothing for what is about the whole table. */
  name?: string;
  sql: string;
  words: Token[];
};
/** The parts between the commas of a `CREATE TABLE`. */
export function partsOf(sql: string): Part[] {
  const all = tokens(sql), open = all.findIndex((t) => t.text === "("), parts: Part[] = [];
  if (open < 0) return [];
  let depth = 0, first = open + 1;
  for (let i = open + 1; i < all.length; i++) {
    const { text } = all[i];
    if (text === "(") depth++;
    else if (text === ")" && depth) depth--;
    else if (!depth && (text === "," || text === ")")) {
      const words = all.slice(first, i);
      if (words.length) {
        const whole = words[0].kind === "word" && /^(constraint|primary|unique|check|foreign)$/i.test(words[0].text);
        parts.push({ name: whole ? undefined : bare(words[0].text), sql: sql.slice(words[0].from, words.at(-1)!.to), words: whole ? words : words.slice(1) });
      }
      if (text === ")") break;
      first = i + 1;
    }
  }
  return parts;
}
/** What is in the brackets after a word, each time that it is outside of others. */
export function after(sql: string, words: Token[], word: string) {
  const found: string[] = [];
  for (let i = 0, depth = 0; i < words.length; i++) {
    if (words[i].text === ")") depth--;
    if (words[i].text === "(") depth++;
    if (depth || !same(words[i].text, word) || words[i + 1]?.text !== "(") continue;
    let end = i + 1;
    for (let d = 0; end < words.length; end++) { if (words[end].text === "(") d++; else if (words[end].text === ")" && !--d) break; }
    found.push(sql.slice(words[i + 1].to, words[end]?.from ?? sql.length).trim());
    i = end;
  }
  return found;
}
/** Whether words follow each other, outside of brackets. */
export function has(words: Token[], ...wanted: string[]) {
  let depth = 0;
  return words.some((t, i) => {
    if (t.text === "(") depth++;
    if (t.text === ")") depth--;
    return !depth && wanted.every((w, n) => words[i + n]?.kind === "word" && same(words[i + n].text, w));
  });
}
/** The name of the index that a statement makes. */
export function indexName(sql: string) {
  const all = tokens(sql), at = all.findIndex((t) => same(t.text, "index"));
  return bare(all[at + (same(all[at + 1]?.text ?? "", "if") ? 4 : 1)]?.text ?? "");
}
