/** The saved queries: each is a file that the backend keeps, written a moment after typing. */
import { dbQueryCreate, dbQueryRemove, dbQueryRename, dbQueryWrite, type SavedQuery } from "./api";
import { refreshQueries } from "./store";

/** Where one is: its connection, database and name. */
export type Place = SavedQuery & { connection: string };
type Waiting = { text: string; timer: ReturnType<typeof setTimeout>; failed: (e: unknown) => void };

const waiting = new Map<string, Waiting>();
const keyOf = (q: Place) => JSON.stringify([q.connection, q.schema, q.name]);

/** Writes the text soon, also if its card closes first. */
export function saveLater(q: Place, text: string, failed: (e: unknown) => void) {
  clearTimeout(waiting.get(keyOf(q))?.timer);
  waiting.set(keyOf(q), { text, failed, timer: setTimeout(() => void flush(q), 300) });
}

/** Writes now what is waiting. */
export async function flush(q: Place) {
  const key = keyOf(q);
  const one = waiting.get(key);
  if (!one) return;
  clearTimeout(one.timer);
  waiting.delete(key);
  await dbQueryWrite(q.connection, q.schema, q.name, one.text).catch(one.failed);
}

globalThis.addEventListener?.("pagehide", () => {
  for (const key of waiting.keys()) {
    const [connection, schema, name] = JSON.parse(key);
    void flush({ connection, schema, name });
  }
});

/** The name may get a number, if there is one already. */
export async function createQuery(connection: string, schema: string, name: string, text = ""): Promise<Place> {
  const made = await dbQueryCreate(connection, schema, name, text);
  await refreshQueries(connection);
  return { connection, schema, name: made };
}

/** Renames it, or moves it to another database. */
export async function moveQuery(q: Place, schema: string, name: string): Promise<Place> {
  await flush(q);
  const moved = { connection: q.connection, schema, name: await dbQueryRename(q.connection, q.schema, q.name, schema, name) };
  // Typed while it moved.
  const late = waiting.get(keyOf(q));
  if (late && keyOf(q) !== keyOf(moved)) {
    clearTimeout(late.timer);
    waiting.delete(keyOf(q));
    saveLater(moved, late.text, late.failed);
  }
  await refreshQueries(q.connection);
  return moved;
}

export async function removeQuery(q: Place) {
  await flush(q);
  await dbQueryRemove(q.connection, q.schema, q.name);
  await refreshQueries(q.connection);
}
