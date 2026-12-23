/** What a deno-krv config says about its tables: for the diagram, and for reading their rows. Only its public shape is read. */
import { arrange, field, type Field, literal, type Model, type Table, tablesOf } from "./model.ts";

// deno-lint-ignore no-explicit-any
export type Any = any;
export type Config = { tables?: readonly Any[]; validators?: Record<string, readonly [Any, Any]>; transforms?: Any };
export type Info = {
  name: string;
  type: string;
  stored: string;
  optional: boolean;
  key: boolean;
  ref?: string;
  options?: string[];
  plain: "string" | "number" | "boolean" | "option" | "json" | "time" | "date" | "bigint";
  fixed: string;
};
export type Shape = {
  name: string;
  key: string[];
  literals: string[];
  /** It holds one value, such as settings. */
  single: boolean;
  fields: Info[];
  indexes: { name: string; fields: string[]; unique: boolean; using: string }[];
  incoming: { table: string; field: string; unset: string }[];
  fits: (key: readonly unknown[]) => boolean;
};

const isPart = (part: string) => /^\{.+\}$/.test(part);
export const nameOfKey = (key: readonly string[]) => key.filter((p) => !isPart(p)).join(".");

/** `tags[]&?` in its parts. */
export function splitName(raw: string) {
  const optional = raw.endsWith("?"), rest = optional ? raw.slice(0, -1) : raw;
  const [, name, shapes, stored = ""] = /^([\w$]+)((?:\[\]|\{\})*)(.*)$/u.exec(rest) ?? [undefined, rest, ""];
  return { name, shapes, stored, optional };
}

const baseOf = (spec: unknown) => (typeof spec === "string" ? /^([\w$]+)(\(.*\))?$/.exec(spec)?.[1] : undefined);
/** The validator that a type names, with how it is declared. */
const validatorOf = (config: Config, spec: unknown) => {
  const base = baseOf(spec);
  return base ? Object.entries(config.validators ?? {}).find(([n]) => n.split("(")[0] === base) : undefined;
};
const isChoice = (s: unknown) => typeof s === "string" && /^\|.*\|$/.test(s);
const isRef = (s: unknown): s is `{${string}}` => typeof s === "string" && /^\{.+\..+\}$/.test(s);
const targetOf = (ref: string) => ref.slice(1, ref.lastIndexOf("."));

const said = (s: unknown): string =>
  isChoice(s) ? JSON.stringify((s as string).slice(1, -1))
  : typeof s === "string" ? s
  : Array.isArray(s) ? s.map(said).join(" | ")
  : s && typeof s === "object" ? `{ ${Object.entries(s).map(([k, v]) => `${k}: ${said(v)}`).join(", ")} }`
  : String(s);

function info(config: Config, key: readonly string[], raw: string, spec: unknown): Info {
  const { name, shapes, stored, optional } = splitName(raw);
  const all = Array.isArray(spec) ? spec : [spec], ref = all.find(isRef);
  const values = all.filter((s) => s !== undefined && s !== null);
  const options = !ref && values.length && values.every((s) => typeof s !== "string" || isChoice(s)) && (Array.isArray(spec) || isChoice(spec)) && values.every((s) => typeof s !== "object")
    ? values.map((s) => (typeof s === "string" ? s.slice(1, -1) : String(s))) : undefined;
  const base = validatorOf(config, spec)?.[1][0] ?? baseOf(spec);
  const plain = shapes || (spec && typeof spec === "object" && !Array.isArray(spec)) || base === "unknown" || (Array.isArray(spec) && !options && !ref) || (base && typeof base === "object") ? "json"
    : options ? (values.every((s) => typeof s === "number") ? "number" : values.every((s) => typeof s === "boolean") ? "boolean" : "option")
    : ["number", "boolean", "date", "bigint"].includes(base as string) ? base as Info["plain"] : "string";
  return {
    name, stored, options, plain, optional: optional || all.includes(undefined), fixed: "",
    type: said(spec) + shapes, ref: ref && targetOf(ref),
    key: all.length === 1 && typeof spec === "string" && isPart(spec) && key.includes(spec),
  };
}

/** The tables of a config, as rows need them. */
export function shapesOf(config: Config): Shape[] {
  const shapes = (config.tables ?? []).map((t: Any): Shape => {
    const literals = t.key.filter((p: string) => !isPart(p));
    const auto = (name: string, optional = false): Info => ({ name, type: "number", stored: "", optional, key: false, plain: "time", fixed: "auto" });
    return {
      name: nameOfKey(t.key), key: [...t.key], literals, single: literals.length === t.key.length, incoming: [],
      fields: [
        ...Object.entries(t.schema).map(([raw, spec]) => info(config, t.key, raw, spec)),
        ...(t.timestamps === false ? [] : [auto("createdAt"), auto("updatedAt")]),
        auto("expireAt", true),
      ],
      indexes: Object.entries(t.indexes ?? {}).map(([name, i]: [string, Any]) => ({ name, fields: [...i.fields], unique: !!i.unique, using: typeof i.using === "string" ? i.using : i.using ? "#" : "" })),
      fits: (key) => key.length === t.key.length && t.key.every((p: string, i: number) => isPart(p) || p === key[i]),
    };
  });
  for (const from of shapes) for (const f of from.fields) if (f.ref) {
    shapes.find((s) => s.name === f.ref)?.incoming.push({ table: from.name, field: f.name, unset: f.optional ? "undefined" : /\bnull\b/.test(f.type) ? "null" : "" });
  }
  return shapes;
}

/** A type of the project as its text, for what the diagram has no words for. */
const codeOf = (v: unknown): string =>
  v === undefined ? "undefined" : typeof v === "bigint" ? `${v}n` : Array.isArray(v) ? `[${v.map(codeOf).join(", ")}]`
  : v && typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${/^\w+$/.test(k) ? k : JSON.stringify(k)}: ${codeOf(x)}`).join(", ")} }` : JSON.stringify(v);

const KINDS = ["string", "number", "boolean", "date", "bigint", "unknown"];
function fieldOf(config: Config, table: Any, raw: string, spec: unknown): Field {
  const { name, shapes, stored, optional } = splitName(raw), id = `${nameOfKey(table.key)}.${name}`;
  const made = { ...field({ name }), id, stored, optional, shape: shapes as Field["shape"] };
  const code = (): Field => ({ ...made, kind: "code", text: codeOf(spec) });
  if (shapes.length > 2 || !["", "&", "*", "#", "~"].includes(stored)) return code();
  if (typeof spec === "string") {
    if (isRef(spec)) return { ...made, kind: "ref", ref: targetOf(spec), key: table.key.includes(spec) };
    if (isPart(spec)) return { ...made, key: true, placeholder: spec.slice(1, -1) };
    if (isChoice(spec)) return { ...made, kind: "choice", options: [spec.slice(1, -1)] };
    if (KINDS.includes(spec)) return { ...made, kind: spec as Field["kind"] };
    if (spec === "id" || validatorOf(config, spec)) return { ...made, kind: "custom", text: spec };
    return code();
  }
  // The diagram writes choices separated by commas or bars.
  if (Array.isArray(spec) && spec.length && spec.every((s) => isChoice(s) && !/[,|]/.test(s.slice(1, -1)))) return { ...made, kind: "choice", options: spec.map((s) => s.slice(1, -1)) };
  if (spec && typeof spec === "object" && !Array.isArray(spec) && Object.entries(spec).every(([k, v]) => /^[\w$]+\??$/.test(k) && typeof v === "string" && /^[\w$]+$/.test(v))) {
    return { ...made, kind: "object", text: codeOf(spec).replaceAll('"', "") };
  }
  return code();
}

export type Places = Record<string, [number, number]>;
/** The diagram of a config. `fixed` tells why a table cannot be changed in it. */
export function modelOf(config: Config, places: Places = {}, fixed: Record<string, string> = {}): Model {
  const tables = config.tables ?? [];
  const model: Model = tables.map((t: Any): Table => {
    const name = nameOfKey(t.key), fields = Object.entries(t.schema).map(([raw, spec]) => fieldOf(config, t, raw, spec));
    const more: Table["more"] = [];
    for (const [index, i] of Object.entries(t.indexes ?? {}) as [string, Any][]) {
      const one = i.fields.length === 1 && fields.find((f) => f.name === i.fields[0]);
      if (one && !one.index && !one.key && (i.using ?? "") === (one.stored === "&" ? "#" : "")) {
        one.index = i.unique ? "unique" : "index";
        if (index !== `by${one.name[0].toUpperCase()}${one.name.slice(1)}`) one.indexName = index;
      } else more.push({ name: index, fields: i.fields.map((n: string) => `${name}.${n}`), ...(i.unique && { unique: true }), ...(i.using && { using: i.using }) });
    }
    return { id: name, name, x: 0, y: 0, fields, ...(more.length && { more }), ...(fixed[name] && { fixed: fixed[name] }) };
  });
  // Written back, each has to come out as it is. One that would not is only shown.
  const back = tablesOf(model);
  model.forEach((t, i) => {
    const { key, schema } = tables[i];
    if (!t.fixed && literal(back[i].key) !== literal(key)) t.fixed = "Its key has parts that the diagram cannot change.";
    if (!t.fixed && Object.entries(back[i].schema).some(([k, v]) => !(k in schema) || literal(v) !== codeOf(schema[k]))) t.fixed = "It has a field that the diagram cannot write back.";
  });
  return placed(model, places);
}

/** Those without a place get one that covers no other. */
export function placed(model: Model, places: Places): Model {
  const known = model.filter((t) => places[t.name]);
  if (!known.length) return arrange(model);
  const at = arrange(model), left = Math.min(...at.map((t) => t.x)), right = Math.max(...known.map((t) => places[t.name][0])) + 340;
  return at.map((t) => (places[t.name] ? { ...t, x: places[t.name][0], y: places[t.name][1] } : { ...t, x: right + t.x - left }));
}

/** The tables of a file that nothing describes, from its rows. */
export function infer(rows: { key: readonly unknown[]; value: Any }[]): Model {
  const groups = new Map<string, { key: unknown; value: Any }[]>();
  for (const { key, value } of rows) {
    if (key[0] === "__krv" || key.length < 2 || !value || typeof value !== "object" || !key.slice(0, -1).every((p) => typeof p === "string")) continue;
    const name = key.slice(0, -1).join(".");
    groups.set(name, [...(groups.get(name) ?? []), { key: key.at(-1), value }]);
  }
  const model: Model = [...groups].map(([name, rows]) => {
    const isKey = (n: string) => rows.every((r) => r.value[n] === r.key);
    const names = [...new Set(rows.flatMap((r) => Object.keys(r.value)))].filter((n) => /^[\w$]+$/.test(n) && !/^(created|updated|expire|deleted)At$/.test(n)).sort((a, b) => +isKey(b) - +isKey(a));
    const key = names.find(isKey);
    return {
      id: name, name, x: 0, y: 0,
      ...(!key && { fixed: "No field has the key of its rows." }),
      fields: names.map((n): Field => {
        const values = rows.map((r) => r.value[n]).filter((v) => v !== undefined), first = values[0], one = Array.isArray(first) ? first[0] : first;
        const same = (type: string) => values.flat().every((v) => typeof v === type);
        const kind = same("number") ? "number" : same("boolean") ? "boolean" : same("bigint") ? "bigint" : one instanceof Date ? "date" : same("string") ? "string" : "unknown";
        const to = n !== key && kind === "string" && !Array.isArray(first) && [...groups].find(([, others]) => values.every((v) => others.some((o) => o.key === v)));
        return { ...field({ name: n, kind: to ? "ref" : kind, ref: to ? to[0] : undefined, key: n === key, shape: values.every(Array.isArray) ? "[]" : "", optional: values.length < rows.length }), id: `${name}.${n}` };
      }),
    };
  });
  return arrange(model);
}
