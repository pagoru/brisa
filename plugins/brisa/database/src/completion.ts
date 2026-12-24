/** Completes the tables and columns of a database in SQL. */
import { type Completion, type CompletionContext, type CompletionResult, ifNotIn } from "@codemirror/autocomplete";
import { keywordCompletionSource, MySQL, schemaCompletionSource, type SQLConfig, type SQLNamespace } from "@codemirror/lang-sql";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { dbNames, type Names } from "@brisa/parts/database/api";
import { quoted } from "@brisa/parts/database/format";
import { ask } from "./store";

const known = new Map<string, Promise<Names>>();

/** Asked once for each database, until something may have changed. */
export function namesOf(id: string, schema: string): Promise<Names> {
  const key = JSON.stringify([id, schema]);
  let names = known.get(key);
  if (!names) {
    names = ask(id, dbNames(id, schema));
    known.set(key, names);
    names.catch(() => known.delete(key));
  }
  return names;
}

export function forgetNames(id: string) {
  for (const key of known.keys()) if (JSON.parse(key)[0] === id) known.delete(key);
}

/** Above the keywords, which are known by heart. */
const column = (label: string, table?: string): Completion => ({ label, apply: quoted(label), type: "property", detail: table, boost: 20 });

/** The columns of the tables that the statement names, where no `table.` says of which. */
export function columnsHere(names: Names) {
  const tables = new Map(names.map(([table, columns]) => [table.toLowerCase(), { table, columns }]));
  return ({ state, pos, explicit }: CompletionContext): CompletionResult | null => {
    let node = syntaxTree(state).resolveInner(pos, -1);
    if (/String|Comment|Quoted/.test(node.name)) return null;
    while (node.name !== "Statement" && node.parent) node = node.parent;
    const before = state.sliceDoc(node.from, pos);
    const word = /[\w$]*$/.exec(before)![0];
    if ((!word && !explicit) || before.at(-word.length - 1) === ".") return null;
    const words = new Set(state.sliceDoc(node.from, Math.max(node.to, pos)).toLowerCase().match(/[\w$\u0080-\uffff]+/g));
    const options = [...words].flatMap((word) => {
      const found = tables.get(word);
      return found?.columns.map((label) => column(label, found.table)) ?? [];
    });
    return options.length ? { from: pos - word.length, options, validFor: /^[\w$]*$/ } : null;
  };
}

const keywords = keywordCompletionSource(MySQL);
/** None after a point: only a name can follow. */
const keywordsHere = (context: CompletionContext) => (context.matchBefore(/\.\s*[\w$]*$/) ? null : keywords(context));

/** As the package's own `sql`, which also offers names inside strings and comments. */
const mysql = (config: SQLConfig): Extension => [
  MySQL.language,
  MySQL.language.data.of({ autocomplete: ifNotIn(["String", "LineComment", "BlockComment"], schemaCompletionSource({ ...config, dialect: MySQL })) }),
  MySQL.language.data.of({ autocomplete: keywordsHere }),
];

/** SQL for the query editor: `names` are those of `schema` and of any other that is known. */
export function queryLanguage(schemas: string[], schema: string, names: Record<string, Names>): Extension {
  const tree: Record<string, SQLNamespace> = {};
  for (const name of schemas) tree[name] = {};
  for (const [name, tables] of Object.entries(names)) tree[name] = Object.fromEntries(tables);
  return [
    mysql({ schema: tree, defaultSchema: schema || undefined }),
    MySQL.language.data.of({ autocomplete: columnsHere(names[schema] ?? []) }),
  ];
}

/** SQL for a part of a query on one table, as its `WHERE`. */
export const partLanguage = (table: string, columns: string[]): Extension =>
  mysql({ schema: { [table]: columns.map((name) => column(name)) }, defaultTable: table });
