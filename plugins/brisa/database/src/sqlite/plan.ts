/** The plan of SQLite in plain words. */
export type LitePlan = { depth: number; text: string; about: string; slow: boolean };

const WORDS = /^(on|where|select|join|from|and|or|by|as|left|inner|cross|natural|update|into)$/i;
function about(text: string, sql: string) {
  // `o` of `FROM orders o`.
  const table = (alias: string) => { const all = [...sql.matchAll(/(\w+)"?\s+(?:AS\s+)?"?(\w+)/gi)].find((m) => m[2] === alias && !WORDS.test(m[1])); return all?.[1] ?? alias; };
  const by = (columns: string) => columns.replace(/[=<>]+\?/g, "").replace(/\bAND\b/g, "and");
  let m;
  if ((m = /^SEARCH (\S+) USING INTEGER PRIMARY KEY/.exec(text))) return `Finds rows of ${table(m[1])} by the key`;
  if ((m = /^SEARCH (\S+) USING PRIMARY KEY \((.*)\)/.exec(text))) return `Finds rows of ${table(m[1])} by ${by(m[2])}`;
  if ((m = /^SEARCH (\S+) USING (?:COVERING )?INDEX sqlite_autoindex\S+ \((.*)\)/.exec(text))) return `Finds rows of ${table(m[1])} by ${by(m[2])}`;
  if ((m = /^SEARCH (\S+) USING AUTOMATIC .*\((.*)\)/.exec(text))) return `Makes an index of ${table(m[1])} by ${by(m[2])}, just for this query`;
  if ((m = /^SEARCH (\S+) USING (?:COVERING )?INDEX (\S+) \((.*)\)/.exec(text))) return `Finds rows of ${table(m[1])} by ${by(m[3])}, with the index ${m[2]}`;
  if ((m = /^SCAN (\S+) USING (?:COVERING )?INDEX (\S+)/.exec(text))) return `Reads all of ${table(m[1])}, in the order of the index ${m[2]}`;
  if ((m = /^SCAN (\S+)$/.exec(text)) && m[1] !== "CONSTANT") return `Reads every row of ${table(m[1])}`;
  if ((m = /^USE TEMP B-TREE FOR (.*)/.exec(text))) return `Sorts the rows for ${m[1]}`;
  if ((m = /^(?:CO-ROUTINE|MATERIALIZE) (.*)/.exec(text))) return `Works out ${m[1]} first`;
  return text;
}
/** With what makes a query slow: reading a whole table to find a few of its rows. */
export const planOf = (plan: { depth: number; text: string }[], sql: string): LitePlan[] =>
  plan.map((p) => ({ ...p, about: about(p.text, sql), slow: (/^SCAN \S+$/.test(p.text) && /\bWHERE\b/i.test(sql) && !/\bJOIN\b/i.test(sql)) || /AUTOMATIC/.test(p.text) }));
