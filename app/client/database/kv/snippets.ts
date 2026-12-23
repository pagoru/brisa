/** Calls to start from, with the keys that show. */
import type { KvFull } from "./api";
import { keyOf, textOf, valueOf } from "../../../core/kv/value";

const named = (prefix: string) => { const first = keyOf(prefix, true).filter((p) => typeof p === "string")[0] as string | undefined; return first && /^[a-z_]\w*$/i.test(first) ? first : "entries"; };

export const listOf = (prefix: string, reverse: boolean) => `kv.list({ prefix: ${prefix || "[]"} }, { limit: 100${reverse ? ", reverse: true" : ""} });`;

export function callsOf(prefix: string, reverse: boolean, entry?: KvFull): { label: string; text: string }[] {
  const some = named(prefix || "[]");
  const list = [
    { label: "List These Entries", text: listOf(prefix, reverse) },
    { label: "Go Through Them", text: `for await (const { key, value } of kv.list({ prefix: ${prefix || "[]"} })) {\n  console.log(key, value);\n}` },
    { label: "Count Them", text: `let ${some}Count = 0;\nfor await (const _ of kv.list({ prefix: ${prefix || "[]"} })) ${some}Count++;\n${some}Count;` },
  ];
  if (!entry) return list;
  const value = valueOf(entry.value), first = entry.kind === "object" ? Object.entries(value as object).find(([k]) => k !== "id") : undefined;
  return [
    ...list,
    { label: "Get This Entry", text: `await kv.get(${entry.key});` },
    entry.kind === "counter"
      ? { label: "Add to This Counter", text: `await kv.atomic().sum(${entry.key}, 1n).commit();` }
      : { label: "Set This Entry", text: `await kv.set(${entry.key}, ${textOf(value, 80)});` },
    ...(first ? [{ label: "Change It Safely", text: `// Written only if no one else changed it since it was read.\nconst entry = await kv.get(${entry.key});\nawait kv.atomic()\n  .check(entry)\n  .set(entry.key, { ...entry.value, ${first[0]}: ${textOf(first[1])} })\n  .commit();` }] : []),
    { label: "Delete This Entry", text: `await kv.delete(${entry.key});` },
  ];
}
