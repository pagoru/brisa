import { ask as confirm } from "@brisa/parts/dialog";
import { changed, rootOf } from "../krv/api";
import { fail } from "../krv/use";
import { refreshQueries } from "../store";
import { callsIn, kvClear, kvRefresh } from "./api";

/** Deletes everything in a database, when the user is sure. */
export async function clear(id: string, name: string, copy = false) {
  const sure = await confirm(`Delete everything in ${name}? Every entry goes. The project's files stay. ${copy ? "It is a copy: the database it was made from is not touched." : "It is backed up first, so Backups can bring it back."}`, { title: "Clear Database", kind: "warning", okLabel: "Clear" });
  if (sure) await kvClear(id, "[]").then(() => changed(id), fail);
}

/** Reads the database and its calls again. */
export async function refresh(id: string) {
  await kvRefresh(id).catch(fail);
  await refreshQueries(callsIn(rootOf(id))).catch(fail);
  changed(id);
}
