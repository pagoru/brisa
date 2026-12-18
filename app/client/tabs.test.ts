import { pathItems } from "./copyPath";
import { tabMenu } from "./tabs";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

function copied(root: string, path: string) {
  const texts: string[] = [];
  const items = pathItems(root, path, (text) => texts.push(text));
  items.forEach((it) => it.run());
  return [items.map((it) => it.label), texts];
}

/** The copy items of the menu of a tab, which is not the one in front. */
function labels(contentComponent: string, path?: string) {
  const panel = { view: { contentComponent }, params: path ? { path } : {} } as Record<string, unknown>;
  const front = { view: { contentComponent: "editor" }, params: { path: "/p/front.ts" } };
  panel.group = { panels: [front, panel], activePanel: front };
  const items = tabMenu("/p")({ panel, api: {} } as never) as (string | { label: string })[];
  return items.flatMap((it) => (typeof it === "object" && it.label.startsWith("Copy") ? [it.label] : []));
}

Deno.test("a file copies its whole path, and the one from the project folder", () => {
  same(copied("/p", "/p/src/a b.ts"), [["Copy Path", "Copy Relative Path"], ["/p/src/a b.ts", "src/a b.ts"]]);
});

Deno.test("a file outside the project only has a whole path", () => {
  same(copied("/p", "/p2/a.ts"), [["Copy Path"], ["/p2/a.ts"]]);
});

Deno.test("tabs of files can copy their path, others cannot", () => {
  same(labels("editor", "/p/a.ts"), ["Copy Path", "Copy Relative Path"]);
  same(labels("editor", "/etc/hosts"), ["Copy Path"]);
  same(labels("terminal"), []);
  same(labels("files"), []);
});
