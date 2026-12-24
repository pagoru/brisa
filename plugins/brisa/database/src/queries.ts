/** The saved queries: each is a file that the backend keeps, written a moment after typing. */
import { dbQueryCreate, dbQueryJoin, dbQueryLatest, dbQueryRead, dbQueryRemove, dbQueryRename, dbQueryWrite, type Joined, type SavedQuery } from "@brisa/parts/database/api";
import { refreshQueries } from "./store";

/** Where one is: its connection, database and name. */
export type Place = SavedQuery & { connection: string };
type Waiting = { text: string; timer: ReturnType<typeof setTimeout>; failed: (e: unknown) => void };

const waiting = new Map<string, Waiting>();
const keyOf = (q: Place) => JSON.stringify([q.connection, q.schema, q.name]);

function placeOf(key: string): Place {
  const [connection, schema, name] = JSON.parse(key);
  return { connection, schema, name };
}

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
    void flush(placeOf(key));
  }
});

/** The name may get a number, if there is one already. */
export async function createQuery(connection: string, schema: string, name: string, text = ""): Promise<Place> {
  const made = await dbQueryCreate(connection, schema, name, text);
  await refreshQueries(connection);
  return { connection, schema, name: made };
}

type Editor = { text: () => string; change: (joined: Joined) => void };
/** The open ones, by their card. */
const editors = new Map<object, { place: () => Place; editor: Editor }>();

/** While it is open, its editor has the text, not the file. Answers what ends that. */
export function edits(place: () => Place, editor: Editor) {
  const card = {};
  editors.set(card, { place, editor });
  return () => void editors.delete(card);
}

/** Where the cursor goes in one that opens next. */
const starts = new Map<string, number>();
export function startOf(q: Place) {
  const at = starts.get(keyOf(q)) ?? 0;
  starts.delete(keyOf(q));
  return at;
}

/** The text with a query after the others, and where that one starts. */
export function joinedText(text: string, { end, from, text: more }: Joined) {
  const before = end === null ? text.slice(0, from) : `${text.slice(0, end)};${text.slice(end, from)}`;
  return { text: before + more, at: before.length + more.length - more.trimStart().length };
}

async function add(connection: string, schema: string, more: string): Promise<Place> {
  await Promise.all([...waiting.keys()].map((key) => flush(placeOf(key))));
  const name = await dbQueryLatest(connection, schema);
  if (name === null) return createQuery(connection, schema, "Query", more);
  const q = { connection, schema, name };
  const open = [...editors.values()].find(({ place }) => keyOf(place()) === keyOf(q))?.editor;
  if (open) {
    for (;;) {
      const text = open.text();
      const joined = await dbQueryJoin(text, more);
      // Typed in the meantime.
      if (text === open.text()) return open.change(joined), q;
    }
  }
  const old = await dbQueryRead(connection, schema, name);
  const { text, at } = joinedText(old, await dbQueryJoin(old, more));
  await dbQueryWrite(connection, schema, name, text);
  starts.set(keyOf(q), at);
  return q;
}

let adding: Promise<unknown> = Promise.resolve();
/** Puts a query at the end of the one that was written last, or in a new one if there is none. One at a time. */
export function addToLatest(connection: string, schema: string, more: string): Promise<Place> {
  const next = adding.then(() => add(connection, schema, more));
  adding = next.catch(() => {});
  return next;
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
