/** PHP's own functions that build, change or read arrays, and what they call closures with. */
import { addKey, all, elements, isIndex, listOf, merge, named, none, type Lazy, type Type } from "./types";

/** Calls a function value with these arguments and gives what it returns. */
export type Callback = (args: Lazy[]) => Type;
type Tools = { call: (argument: number, args: Lazy[]) => Type; variable: (name: string) => Type };
type Builtin = (args: Lazy[], tools: Tools) => Type;

const same: Builtin = ([array]) => array?.() ?? none();
const value: Builtin = ([array]) => all(elements(array?.() ?? none()));
const merged: Builtin = (args) => merge([named("array"), ...args.map((it) => it())]);
const is = (...names: string[]): Builtin => () => named(...names);
const listed: Builtin = ([array]) => listOf(...elements(array?.() ?? none()));
const textsAsKeys = (names: Type, values: Lazy[]): Type => {
  const out = named("array");
  for (const name of names.texts) addKey(out, name, values, []);
  if (!names.texts.size) out.items.push(...values);
  return out;
};

const array: Record<string, Builtin> = {
  array_map: (args, { call }) => {
    const [, first, ...others] = args;
    const list = first?.() ?? none();
    const out = named("array");
    // One array keeps its keys; with more they are lost.
    if (!others.length) for (const [name, key] of list.keys) if (!isIndex(name)) addKey(out, name, [() => call(0, key.values.length ? [() => all(key.values)] : [])], key.at);
    const rest = others.length ? elements(list) : [...list.items, ...[...list.keys].filter(([name]) => isIndex(name)).flatMap(([, key]) => key.values)];
    if (rest.length || !out.keys.size) out.items.push(() => call(0, [() => all(rest), ...others.map((it): Lazy => () => all(elements(it())))]));
    return out;
  },
  array_column: ([rows, column]) => {
    const inner = () => all(elements(rows?.() ?? none()));
    const wanted = column?.() ?? none();
    const picked: Lazy = wanted.texts.size ? () => all([...wanted.texts].flatMap((name) => inner().keys.get(name)?.values ?? [])) : inner;
    return listOf(picked);
  },
  array_combine: ([names, values]) => textsAsKeys(all(elements(names?.() ?? none())), elements(values?.() ?? none())),
  array_fill_keys: ([names, filled]) => textsAsKeys(all(elements(names?.() ?? none())), filled ? [filled] : []),
  array_flip: ([it]) => textsAsKeys(all(elements(it?.() ?? none())), [() => named("int", "string")]),
  array_fill: ([, , filled]) => listOf(...(filled ? [filled] : [])),
  array_pad: ([it, , filled]) => merge([it?.() ?? none(), listOf(...(filled ? [filled] : []))]),
  array_keys: ([it]) => {
    const names = [...(it?.() ?? none()).keys.keys()];
    return listOf(() => (names.length ? { ...named("string"), texts: new Set(names) } : named("int", "string")));
  },
  array_chunk: ([it]) => listOf(() => it?.() ?? none()),
  array_reduce: ([list, , start], { call }) => {
    const first: Lazy = () => start?.() ?? none();
    return merge([first(), call(1, [first, () => all(elements(list?.() ?? none()))])]);
  },
  compact: (args, { variable }) => {
    const out = named("array");
    for (const arg of args) {
      const type = arg();
      for (const name of [...type.texts, ...elements(type).flatMap((it) => [...it().texts])]) addKey(out, name, [() => variable(name)], []);
    }
    return out;
  },
  iterator_to_array: same,
  array_merge: merged, array_merge_recursive: merged, array_replace: merged, array_replace_recursive: merged,
  array_values: listed,
  array_key_first: ([it]) => ({ ...named("string", "int"), texts: new Set((it?.() ?? none()).keys.keys()) }),
  call_user_func: (args, { call }) => call(0, args.slice(1)),
  call_user_func_array: ([, list], { call }) => call(0, [...(list?.() ?? none()).keys.values()].map((key) => () => all(key.values))),
  explode: () => listOf(() => named("string")),
  str_split: () => listOf(() => named("string")),
  preg_split: () => listOf(() => named("string")),
  file: () => listOf(() => named("string")),
  range: () => listOf(() => named("int")),
  array_count_values: () => listOf(() => named("int")),
  func_get_args: is("array"),
};
array.array_key_last = array.array_key_first;
for (const name of ["filter", "reverse", "slice", "splice", "unique", "diff", "diff_key", "diff_assoc", "udiff", "intersect", "intersect_key", "intersect_assoc", "change_key_case"]) array[`array_${name}`] = same;
for (const name of ["array_pop", "array_shift", "current", "pos", "reset", "end", "next", "prev", "max", "min", "array_find"]) array[name] = value;

const returning: Record<string, string> = {
  int: "count sizeof strlen mb_strlen strpos time intval array_push array_unshift rand random_int abs strcmp",
  bool: "in_array isset empty array_key_exists is_array is_string is_null is_int is_numeric str_contains str_starts_with str_ends_with method_exists file_exists sort usort uasort uksort ksort",
  string: "implode join sprintf trim ltrim rtrim strtolower strtoupper ucfirst lcfirst ucwords substr mb_substr str_replace preg_replace str_repeat str_pad json_encode serialize date strval number_format md5 sha1 hash file_get_contents htmlspecialchars dirname basename nl2br gettype get_class",
  float: "floatval round floor ceil microtime array_sum sqrt",
};

export const builtins: Record<string, Builtin> = Object.assign(Object.create(null), array);
for (const [type, names] of Object.entries(returning)) for (const name of names.split(" ")) builtins[name] = is(type);

/** What parameter `index` of a closure gets, when the closure is argument `position` of the built-in `name`. */
export function callbackValue(name: string, position: number, index: number, args: Lazy[], returned: Callback): Type {
  const inside = (at: number) => all(elements(args[at]?.() ?? none()));
  if (name === "array_map" && position === 0) return inside(index + 1);
  if (/^(array_filter|array_walk|array_find|array_any|array_all)$/.test(name) && position === 1 && index === 0) return inside(0);
  if (/^(usort|uasort)$/.test(name) && position === 1) return inside(0);
  if (name === "array_reduce" && position === 1) {
    if (index === 1) return inside(0);
    if (index === 0) return merge([args[2]?.() ?? none(), returned([() => args[2]?.() ?? none(), () => inside(0)])]);
  }
  if (name === "call_user_func" && position === 0) return args[index + 1]?.() ?? none();
  return none();
}
