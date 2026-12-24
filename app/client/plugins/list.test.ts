import { byId, cardsWithout, inUse, namesOf, offNames, pageOn, plugins, pluginOn, toTurnOn, usersOf } from "./list.ts";
import { defaults } from "../settings/schema.ts";
import { railText } from "../railOrder.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const off = (...ids: string[]) => ({ ...defaults, "plugins.off": railText(ids) });
const ids = (list: { id: string }[]) => list.map((it) => it.id);

Deno.test("what a plugin needs is there, and ids are unique", () => {
  for (const it of plugins) for (const need of it.needs ?? []) if (!byId(need)) throw new Error(`${it.id} needs ${need}`);
  same(new Set(ids(plugins)).size, plugins.length);
});

Deno.test("each kind of card has one plugin", () => {
  const cards = plugins.flatMap((it) => it.cards ?? []);
  same(new Set(cards).size, cards.length);
});

Deno.test("as Brisa comes, only what was off before is off", () => {
  same(ids(plugins.filter((it) => !pluginOn(it.id, defaults))), ["ai", "sqlite", "deno-krv", "deno-kv"]);
});

Deno.test("a plugin goes off with what it needs, and comes back with it", () => {
  same(pluginOn("log", off("git")), false);
  same(ids(usersOf("git", defaults)), ["changes", "log", "issues"]);
  same(ids(usersOf("git", off("log"))), ["changes", "issues"]);
  same(cardsWithout(off("git")).filter((it) => it !== "ai"), ["changes", "log", "history", "issues"]);
  same(pluginOn("log", off()), true);
});

Deno.test("turning one on turns on what it needs", () => {
  same(toTurnOn("log", off("git")), ["git"]);
  same(toTurnOn("log", off("log", "git")), ["git", "log"]);
  same(toTurnOn("deno-kv", off("database")), ["database", "deno-kv"]);
  same(toTurnOn("log", off()), []);
});

Deno.test("some have a setting of their own", () => {
  same(pluginOn("chat", { ...defaults, "chat.enabled": false }), false);
  same(pluginOn("chat", off("chat")), true);
});

Deno.test("a page of Settings goes with the last plugin it belongs to", () => {
  same(pageOn("files", off("project")), true);
  same(pageOn("files", off("project", "editor")), false);
  same(pageOn("git", off("git")), false);
  same(pageOn("sync", off("git")), true);
});

Deno.test("the look and the keys are as Brisa comes while their plugins are off", () => {
  const mine = { ...defaults, "appearance.fontSize": 18, "appearance.backgroundTasks": false, "editor.keymap": "eclipse" as const };
  same(inUse(mine, defaults), mine);
  const plain = inUse({ ...mine, "plugins.off": "appearance keymap" }, defaults);
  same([plain["appearance.fontSize"], plain["appearance.backgroundTasks"], plain["editor.keymap"]], [defaults["appearance.fontSize"], false, defaults["editor.keymap"]]);
});

Deno.test("names", () => {
  same([...offNames(" git  todo ")], ["git", "todo"]);
  same(namesOf(["git", "log", "todo"].map((id) => byId(id)!)), "Git, Log and TODO");
});
