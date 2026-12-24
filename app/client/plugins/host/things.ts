/** What goes to the Rust half of a plugin: JSON, and a number for each thing that has functions. */
import { isBrisaError } from "./errors";
import { toBase64 } from "./core";

const isPlain = (value: object) => {
  const from = Object.getPrototypeOf(value) as unknown;
  return from === Object.prototype || from === null;
};
/** Something with functions stays in the window. So does what works out its values when it is asked, such as an open file. */
const isThing = (value: object) => !isPlain(value) || Object.values(Object.getOwnPropertyDescriptors(value)).some((it) => it.get || typeof it.value === "function");

export function createThings() {
  const things = new Map<number, { it: unknown; uses: number }>();
  const ids = new Map<unknown, number>();
  let last = 0;

  const keep = (it: unknown) => {
    const id = ids.get(it) ?? ++last;
    ids.set(it, id);
    const known = things.get(id);
    if (known) known.uses++;
    else things.set(id, { it, uses: 1 });
    return { $ref: id };
  };
  const encode = (value: unknown): unknown => {
    if (value === null || value === undefined) return null;
    if (typeof value === "function") return keep(value);
    if (typeof value === "bigint") return Number(value);
    if (typeof value !== "object") return value;
    if (value instanceof Uint8Array) return { $bytes: toBase64(value) };
    if (value instanceof ArrayBuffer) return { $bytes: toBase64(new Uint8Array(value)) };
    if (value instanceof Date) return value.getTime();
    if (isBrisaError(value) || value instanceof Error) return { kind: isBrisaError(value) ? value.kind : "failed", message: value.message };
    // Rust hears in other ways that it should stop.
    if (value instanceof AbortSignal) return null;
    if (Array.isArray(value)) return value.map(encode);
    if (value instanceof Set) return [...value].map(encode);
    if (isThing(value)) return keep(value);
    return Object.fromEntries(Object.entries(value).filter(([, it]) => it !== undefined).map(([name, it]) => [name, encode(it)]));
  };
  /** The plugin has let go of it. */
  const drop = (id: number) => {
    const known = things.get(id);
    if (!known || --known.uses > 0) return;
    things.delete(id);
    ids.delete(known.it);
  };
  /** The same text for the same input: a file is its path. `fixed` when there is nothing in it that changes by itself. */
  const nameOf = (input: unknown[]) => {
    let fixed = true;
    const name = JSON.stringify(input, (_, it) => {
      if (!it || typeof it !== "object" || Array.isArray(it) || !isThing(it)) return it;
      fixed = false;
      return String((it as { path?: unknown }).path ?? "");
    });
    return { name, fixed };
  };
  return { encode, drop, nameOf, get: (id: number) => things.get(id)?.it };
}
