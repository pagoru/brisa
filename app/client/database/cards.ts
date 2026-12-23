/** Opens the cards of a table and of a query, and keeps those of a query with its file. */
import type { DockviewApi } from "dockview-react";
import { bring, editorPosition } from "../project";
import type { Connection } from "./api";
import { addToLatest, createQuery, moveQuery, removeQuery, type Place } from "./queries";

export type TableParams = { connection: string; schema: string; table: string; where?: string };
export type QueryParams = Place;

export function openTable(api: DockviewApi, { id }: Connection, schema: string, table: string, where?: string) {
  const name = `dbtable:${JSON.stringify([id, schema, table])}`;
  const open = api.getPanel(name);
  if (open) {
    if (where !== undefined) open.api.updateParameters({ where });
    return bring(api, open), open.api.setActive();
  }
  const params: TableParams = { connection: id, schema, table, where };
  api.addPanel({ id: name, component: "dbtable", title: table, params, position: editorPosition(api) });
}

const cardOf = (api: DockviewApi, q: Place) =>
  api.panels.find(({ view, params: p }) =>
    view.contentComponent === "dbquery" && p?.connection === q.connection && p.schema === q.schema && p.name === q.name
  );

export function openQuery(api: DockviewApi, q: Place) {
  const open = cardOf(api, q);
  if (open) return bring(api, open), open.api.setActive();
  api.addPanel({ id: `dbquery:${crypto.randomUUID()}`, component: "dbquery", title: q.name, params: q, position: editorPosition(api) });
}

export const newQuery = async (api: DockviewApi, connection: string, schema: string, name = "Query", text = "") =>
  openQuery(api, await createQuery(connection, schema, name, text));

/** Adds a query to the end of the last one, and shows it there. */
export const addQuery = async (api: DockviewApi, connection: string, schema: string, text: string) =>
  openQuery(api, await addToLatest(connection, schema, text));

/** Renames a query, or moves it to another database, with its card if it is open. */
export async function changeQuery(api: DockviewApi, q: Place, schema: string, name: string) {
  const card = cardOf(api, q);
  const moved = await moveQuery(q, schema, name);
  card?.api.updateParameters(moved);
  card?.api.setTitle(moved.name);
}

export async function deleteQuery(api: DockviewApi, q: Place) {
  const card = cardOf(api, q);
  await removeQuery(q);
  if (card) api.removePanel(card);
}
