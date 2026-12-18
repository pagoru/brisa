/** What the inference knows about a value. Values inside are worked out only when asked for. */
export type Place = { path: string; from: number; to: number };
export type Lazy = () => Type;
/** One key of an array: every value seen for it, and where it is set. */
export type Key = { values: Lazy[]; at: Place[] };
export type Type = {
  keys: Map<string, Key>;
  /** Values under keys that are not known. */
  items: Lazy[];
  /** Full names, without the first backslash. */
  classes: Set<string>;
  /** Scalar types, `array`, `null`… */
  names: Set<string>;
  /** Strings it is known to be. */
  texts: Set<string>;
};

/** More would not fit a popup; it also bounds the work with generated arrays. */
const MAX_KEYS = 500;
/** Repeated unions of the same arrays can double the alternatives at each step. */
const MAX_VALUES = 100;

export const none = (): Type => ({ keys: new Map(), items: [], classes: new Set(), names: new Set(), texts: new Set() });
export const named = (...names: string[]): Type => ({ ...none(), names: new Set(names) });
export const text = (value: string): Type => ({ ...named("string"), texts: new Set([value]) });
export const ofClass = (name: string): Type => ({ ...none(), classes: new Set([name]) });
export const listOf = (...items: Lazy[]): Type => ({ ...named("array"), items });

export function addKey(type: Type, name: string, values: Lazy[], at: Place[]) {
  const known = type.keys.get(name);
  if (known) {
    known.values.push(...values.slice(0, MAX_VALUES - known.values.length));
    known.at.push(...at.slice(0, MAX_VALUES - known.at.length));
  } else if (type.keys.size < MAX_KEYS) type.keys.set(name, { values: values.slice(0, MAX_VALUES), at: at.slice(0, MAX_VALUES) });
}

export function merge(types: Type[]): Type {
  if (types.length === 1) return types[0];
  const out = none();
  for (const type of types) {
    for (const [name, key] of type.keys) addKey(out, name, key.values, key.at);
    out.items.push(...type.items.slice(0, MAX_VALUES - out.items.length));
    for (const part of ["classes", "names", "texts"] as const) for (const it of type[part]) out[part].add(it);
  }
  return out;
}

export const all = (values: Lazy[]): Type => merge(values.map((value) => value()));
/** Any value inside an array. */
export const elements = (type: Type): Lazy[] => [...type.items, ...[...type.keys.values()].flatMap((key) => key.values)];
export const isArray = (type: Type) => type.keys.size > 0 || type.items.length > 0 || type.names.has("array");
export const isIndex = (name: string) => /^(0|-?[1-9]\d*)$/.test(name);

/** A short text for the popup, such as `int|User` or `array{id, name}`. */
export function describe(type: Type, depth = 1): string {
  const parts = new Set<string>([...type.classes].map((name) => name.split("\\").pop()!));
  const keys = [...type.keys.keys()].filter((name) => !isIndex(name));
  const items = [...type.items, ...[...type.keys].filter(([name]) => isIndex(name)).flatMap(([, key]) => key.values)];
  if (keys.length) parts.add(`array{${keys.slice(0, 4).join(", ")}${keys.length > 4 ? ", …" : ""}}`);
  else if (items.length) {
    const inside = depth > 0 ? describe(all(items.slice(0, 5)), depth - 1) : "";
    parts.add(inside ? (inside.includes("|") ? `(${inside})[]` : `${inside}[]`) : "array");
  } else if (type.names.has("array")) parts.add("array");
  for (const name of type.names) if (name !== "array" && name !== "null") parts.add(name);
  if (type.names.has("null")) parts.add("null");
  return [...parts].join("|");
}
