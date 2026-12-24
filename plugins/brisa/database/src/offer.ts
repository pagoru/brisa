import { addQuery, openTable } from "./cards";
import type { PluginApis } from "@brisa/api";
import { dbConnections, dbOpen, dbOpened, dbQuery } from "@brisa/parts/database/api";
import { failure } from "@brisa/parts/database/format";
import { ask } from "@brisa/parts/dialog";
import { problem } from "@brisa/parts/plugins/host/errors";
import { dockOf, plainly } from "@brisa/parts/plugins/host/offering";

/** What this panel gives to other plugins: `brisa.plugins.use("database")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["database"] => {
  const connection = async (id: string) => {
    const it = (await plainly(dbConnections(root))).find((it) => it.id === id || it.name === id);
    if (!it) throw problem("not-found", `There is no connection “${id}”`);
    // With the passwords that it keeps. Without them, the panel asks.
    if (!(await dbOpened()).includes(it.id)) await plainly(dbOpen(root, it.id, {}, []));
    return it;
  };
  return {
    connections: async () => (await plainly(dbConnections(root))).map(({ id, name, kind, database }) => ({ id, name, kind, database })),
    query: async (id, text) => {
      const it = await connection(id);
      const key = `plugin-${crypto.randomUUID()}`;
      const go = (write: boolean) => dbQuery(it.id, key, it.database, text, null, write);
      const { columns, rows, affected, more } = await plainly(go(false).catch(async (error) => {
        if (failure(error).kind !== "writes") throw error;
        if (!(await ask(text, { title: `Change ${it.name}?`, kind: "warning", okLabel: "Run" }))) throw problem("cancelled", "Nothing was changed");
        return go(true);
      }));
      return { columns: columns.map(({ name }) => name), rows: rows.map((row) => row.map((cell) => (cell === null || typeof cell === "string" ? cell : cell.text))), changed: affected ?? undefined, more };
    },
    openTable: async (id, table, schema) => {
      const it = await connection(id);
      openTable(dockOf(root), it, schema ?? it.database, table);
    },
    openQuery: async (id, text = "") => {
      const it = await connection(id);
      await plainly(addQuery(dockOf(root), it.id, it.database, text));
    },
  };
};
