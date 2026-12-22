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

Deno.test("Split opens the second pane, and its item then says Unsplit", () => {
  const params: Record<string, unknown> = { path: "/p/a.ts" };
  const api = { updateParameters: (next: Record<string, unknown>) => Object.assign(params, next) };
  const panel = { view: { contentComponent: "editor" }, params, api } as Record<string, unknown>;
  panel.group = { panels: [panel] };
  const menu = () => tabMenu("/p")({ panel, api } as never) as (string | { label: string; action: () => void })[];
  const pick = (label: string) => menu().find((it) => typeof it === "object" && it.label === label) as { action: () => void };
  pick("Split").action();
  same(params.split, true);
  pick("Unsplit").action();
  same(params.split, false);
});

Deno.test("Split shows only for text files", () => {
  const has = (contentComponent: string, path?: string) => {
    const panel = { view: { contentComponent }, params: path ? { path } : {} } as Record<string, unknown>;
    panel.group = { panels: [panel] };
    const items = tabMenu("/p")({ panel, api: {} } as never) as (string | { label: string })[];
    return items.some((it) => typeof it === "object" && (it.label === "Split" || it.label === "Unsplit"));
  };
  same(has("editor", "/p/a.ts"), true);
  same(has("editor", "/p/a.svg"), true);
  same(has("editor", "/p/a.md"), false);
  same(has("editor", "/p/a.http"), false);
  same(has("editor", "/p/a.zip"), false);
  same(has("editor", "/p/a.png"), false);
  same(has("terminal"), false);
});
