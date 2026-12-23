/** What a test of a database says, from what was found in it. */
import type { LiteProblem } from "./api";
import { kindCheck, q, type Model } from "./model";
import { indexName, partsOf, tokens, bare } from "./sql";

export type RawTest = {
  /** What is wrong with the file itself. */
  file: string[];
  rows: number;
  took: number;
  lost: { table: string; parent: string; column: string | null; where: string | null }[];
  lostCount: number;
  loose: boolean;
  pending: number;
  migrations: number;
  /** Whether the tables are as the migrations leave them. Nothing when that cannot be told. */
  same: boolean | null;
};
type Asked = { id: string; table: string; where: string; value: null };
type Found = Record<string, { found: number; at: string[] }>;

export async function problemsOf(test: RawTest, model: Model, probe: (asked: Asked[]) => Promise<Found>): Promise<LiteProblem[]> {
  const rules = model.filter((t) => !t.module).flatMap((t) => [
    ...t.fields.flatMap((f) => [kindCheck(f), f.check, !f.optional && !f.key && `${q(f.name)} IS NOT NULL`].filter((c): c is string => !!c).map((check) => ({ t, name: f.name, check }))),
    ...t.rest.filter((r) => /^(constraint\s+\S+\s+)?check\b/i.test(r)).map((r) => ({ t, name: "", check: r.slice(r.indexOf("(") + 1, r.lastIndexOf(")")) })),
  ]);
  const found = await probe(rules.map((r, i) => ({ id: String(i), table: r.t.name, where: `NOT (${r.check}\n)`, value: null })));
  const bad = rules.flatMap((r, i) => found[i].at.map((where) => ({ table: r.t.name, where, text: r.check.endsWith("IS NOT NULL") && r.name ? `${r.t.name} with ${where} has no ${r.name}.` : `${r.t.name} with ${where} does not fit ${r.check}.` })));
  const count = rules.reduce((n, _, i) => n + found[i].found, 0);
  const refs = model.flatMap((t) => t.fields.filter((f) => f.kind === "ref").map((f) => ({ t, f })));
  // The first column of an index is enough to follow it.
  const first = (sql: string) => { const open = tokens(sql.slice(sql.search(/\bON\b/i))).find((t, i, all) => all[i - 1]?.text === "("); return open && bare(open.text); };
  const slow = refs.filter(({ t, f }) => !f.index && t.fields.find((x) => x.key) !== f && !t.more.some((s) => indexName(s) && first(s) === f.name) && !t.rest.some((r) => /unique/i.test(r) && partsOf(r)[0]?.sql.replace(/["`[\]]/g, "") === f.name));
  const rows = (n: number) => `${n} ${n === 1 ? "row does" : "rows do"} not fit.`;
  return [
    { name: "File", state: test.file.length ? "bad" : "good", text: test.file.length ? test.file.slice(0, 3).join(" ") : `Nothing is broken in it. ${test.rows} ${test.rows === 1 ? "row" : "rows"}, read in ${test.took} ms.`, rows: [] },
    test.loose || !test.migrations
      ? { name: "Migrations", state: "off", text: test.loose ? "The ones of the project are not for this file." : "The project has none.", rows: [] }
      : { name: "Migrations", state: test.pending || !test.same ? "bad" : "good", text: test.pending ? `${test.pending} of ${test.migrations} did not run here. Run them in Migrations.` : test.same ? `All ${test.migrations} ran, and the tables are as they leave them.` : "Something changed the tables without a migration, so other computers do not get it.", rows: [] },
    { name: "Rows fit their tables", state: count ? "bad" : "good", text: count ? rows(count) : "Every value is one that its column takes.", rows: bad.slice(0, 5) },
    { name: "Relations", state: test.lostCount ? "bad" : refs.length ? "good" : "off", text: test.lostCount ? rows(test.lostCount) : refs.length ? "Every reference leads to a row." : "There are none.", rows: test.lost.map((l) => ({ table: l.table, where: l.where ?? "", text: `${l.table}${l.where ? ` with ${l.where}` : ""} refers to a row of ${l.parent} that is gone${l.column ? `, by ${l.column}` : ""}.` })) },
    { name: "Indexes", state: slow.length ? "off" : "good", text: slow.length ? `${slow.map(({ t, f }) => `${t.name}.${f.name}`).join(", ")} ${slow.length === 1 ? "has" : "have"} no index, so following ${slow.length === 1 ? "that relation" : "those relations"} reads the whole table.` : refs.length ? "Every relation has one." : "No relation needs one.", rows: [] },
  ];
}
