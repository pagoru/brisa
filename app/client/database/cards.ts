/** Opens the cards of a table and of a query. */
import type { DockviewApi } from "dockview-react";
import { bring, editorPosition } from "../project";
import type { Connection } from "./api";

export type TableParams = { connection: string; schema: string; table: string };
export type QueryParams = { connection: string; schema: string; text?: string };

export function openTable(api: DockviewApi, { id }: Connection, schema: string, table: string) {
  const name = `dbtable:${JSON.stringify([id, schema, table])}`;
  const open = api.getPanel(name);
  if (open) return bring(api, open), open.api.setActive();
  const params: TableParams = { connection: id, schema, table };
  api.addPanel({ id: name, component: "dbtable", title: table, params, position: editorPosition(api) });
}

export function openQuery(api: DockviewApi, { id, name }: Connection, schema: string) {
  const params: QueryParams = { connection: id, schema };
  api.addPanel({ id: `dbquery:${crypto.randomUUID()}`, component: "dbquery", title: `Query ${name}`, params, position: editorPosition(api) });
}
