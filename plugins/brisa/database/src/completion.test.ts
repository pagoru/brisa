import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import type { Names } from "../../../../app/client/database/api.ts";
import { partLanguage, queryLanguage } from "./completion.ts";

const shop: Names = [["clients", ["id", "name", "order"]], ["orders", ["id", "client_id"]]];

/** What is offered at `|`. */
async function offered(text: string, language = queryLanguage(["shop", "sys"], "shop", { shop, sys: [["version", ["number"]]] })) {
  const pos = text.indexOf("|");
  const state = EditorState.create({ doc: text.replace("|", ""), extensions: language });
  const sources = state.languageDataAt<(c: CompletionContext) => CompletionResult | null | Promise<CompletionResult | null>>("autocomplete", pos);
  const all = await Promise.all(sources.map((source) => source(new CompletionContext(state, pos, true))));
  return new Set(all.flatMap((r) => r?.options.map((o) => o.label) ?? []));
}

const has = (found: Set<string>, yes: string[], no: string[] = []) => {
  for (const name of yes) if (!found.has(name)) throw new Error(`${name} is missing`);
  for (const name of no) if (found.has(name)) throw new Error(`${name} should not be there`);
};

Deno.test("tables complete, and those of another database after its name", async () => {
  has(await offered("select * from |"), ["clients", "orders", "sys", "select"], ["client_id"]);
  has(await offered("select * from sys.|"), ["version"], ["clients", "select"]);
});

Deno.test("columns complete after a table or its alias", async () => {
  has(await offered("select c.| from clients c join orders o on o.client_id = c.id"), ["name"], ["client_id", "select"]);
  has(await offered("select * from orders where orders.|"), ["client_id"], ["name"]);
  has(await offered("select x.na|"), [], ["names", "name"]);
});

Deno.test("columns of the statement's tables complete on their own", async () => {
  has(await offered("select | from clients; select * from orders"), ["name"], ["client_id"]);
  has(await offered("select * from clients where name = '|'"), [], ["name", "clients"]);
});

Deno.test("a part of a query knows its table", async () => has(await offered("na|", partLanguage("clients", ["id", "name"])), ["name", "id"]));
