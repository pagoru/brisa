/** SQLite's SQL in the editors of its databases: its colors, and its tables and columns to complete. */
import { ifNotIn, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { keywordCompletionSource, schemaCompletionSource, SQLite } from "@codemirror/lang-sql";
import type { Extension } from "@codemirror/state";
import { columnsHere } from "../../database/completion";
type LiteTableInfo = any;
import { lit, q } from "./model";

/** `status = 'paid'`, or a number without quotes. */
export const literalText = (field: string, value: string, number = false) => `${q(field)} = ${number || /^-?\d+(\.\d+)?$/.test(value) ? value : lit(value)}`;

const keywords = keywordCompletionSource(SQLite);
const own = (tables: () => LiteTableInfo[], table?: string) => {
  const names = (): [string, string[]][] => tables().map((t) => [t.name, t.fields.map((f: any) => f.name)]);
  /** The values that a column takes, after `status = `. */
  const values = (c: CompletionContext) => {
    const at = c.matchBefore(/(\w+)\s*(=|<>|!=|IN\s*\()\s*'?\w*$/i), name = at && /^\w+/.exec(at.text)![0], f = name && tables().flatMap((t) => t.fields).find((f) => f.name === name && f.options);
    const from = at && at.from + /^(\w+)\s*(=|<>|!=|IN\s*\()\s*/i.exec(at.text)![0].length;
    return f ? { from: from!, options: f.options!.map((o: any): Completion => ({ label: f.plain === "option" ? lit(o) : o, type: "constant", boost: 50 })) } : null;
  };
  const columns = (c: CompletionContext) => {
    if (!table) return columnsHere(names())(c);
    const word = c.matchBefore(/\w*$/);
    if (!word || (!word.text && !c.explicit) || c.state.sliceDoc(word.from - 1, word.from) === "'") return null;
    return { from: word.from, options: tables().find((t) => t.name === table)!.fields.map((f: any): Completion => ({ label: f.name, apply: q(f.name), type: "property", detail: f.type.length > 22 ? undefined : f.type, boost: 20 })) };
  };
  const schema = (c: CompletionContext) => schemaCompletionSource({ dialect: SQLite, schema: Object.fromEntries(names()) })(c);
  return [values, columns, ...(table ? [] : [schema])].map((source, i) => (i ? ifNotIn(["String", "LineComment", "BlockComment"], source) : source));
};
/** For a query, or with `table` for a part of one on it. */
export const sqlite = (tables: () => LiteTableInfo[], table?: string): Extension => [
  SQLite.language,
  ...own(tables, table).map((autocomplete) => SQLite.language.data.of({ autocomplete })),
  SQLite.language.data.of({ autocomplete: (c: CompletionContext) => (c.matchBefore(/\.\s*\w*$|'\w*$/) ? null : keywords(c)) }),
];

/** The statements of a text, without the empty ones. */
export function statements(text: string) {
  const found: { from: number; to: number }[] = [];
  for (let n = SQLite.language.parser.parse(text).topNode.firstChild; n; n = n.nextSibling) if (n.name === "Statement") found.push({ from: n.from, to: n.to });
  return found;
}
/** The names that a statement leaves open, as `:user`. */
export function openValues(text: string) {
  const names: string[] = [];
  SQLite.language.parser.parse(text).iterate({ enter: (n) => { const t = text.slice(n.from, n.to); if (n.name === "SpecialVar" && /^[:@$]\w+$/.test(t) && !names.includes(t)) names.push(t); } });
  return names;
}
