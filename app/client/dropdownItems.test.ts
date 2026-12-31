import { assertEquals } from "jsr:@std/assert@1";
import type { Item } from "./Dropdown";
import { isEntry, search } from "./dropdownItems.ts";

const run = () => {};
const items: Item[] = [
  { label: "Fetch", run },
  { label: "Pull", items: [{ label: "Pull with Merge", run }, { label: "Pull with Rebase", run }] },
  { label: "Push", disabled: true, run },
  "separator",
  { heading: "Local" },
  { label: "main", run },
  { label: "fix/merge", run },
];
const names = (found: Item[]) => found.map((it) => (typeof it === "object" && "label" in it ? it.label : it));

Deno.test("a search finds branches and what is inside a submenu, and nothing that is off", () => {
  assertEquals(names(search(items, "merge")), ["Pull with Merge", "fix/merge"]);
  assertEquals(names(search(items, "push")), []);
  assertEquals(search(items, ""), items);
});

Deno.test("the keys stop at submenus, not at headings or what is off", () => {
  assertEquals(names(items.filter(isEntry)), ["Fetch", "Pull", "main", "fix/merge"]);
});
