import { nameAt, type NameQuery, namesIn } from "./classText.ts";
import { ClassUses } from "./classUses.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};
/** Each place as its name, with what is written there when that differs. */
const names = (path: string, text: string, side: "rules" | "uses") =>
  namesIn(path, text)[side].map(({ name, kind, from, to }) => {
    const written = text.slice(from, to);
    return (kind === "id" ? "#" : "") + name + (written === name ? "" : `<${written}>`);
  });

Deno.test("rules: compound, nested and suffixed selectors", () => {
  equal(names("a.css", "a.btn:hover, #top > .x-1 { margin: .5em; color: #fff }\n@media (x) { .y:not(.z) {} }", "rules"), ["btn", "#top", "x-1", "y", "z"]);
  equal(names("a.scss", ".menu { &-item { &.active {} &:hover { &-no {} } } &__x, .other & {} @media (x) { &-wide {} } }", "rules"),
    ["menu", "menu-item<&-item>", "active", "menu-item-no<&-no>", "menu__x<&__x>", "other", "menu-wide<&-wide>"]);
  equal(names("a.scss", ".a, .b { &-c {} }\n/* .no */ .d-#{$x} { } // .nope\n.e {}", "rules"), ["a", "b", "a-c<&-c>", "b-c<&-c>", "e"]);
  equal(names("a.html", "<p class='q'>\n<style>\n.q { }\n</style>", "rules"), ["q"]);
});

Deno.test("uses: attributes, helpers and conditional strings", () => {
  equal(names("a.html", `<b class="btn btn-primary" id="top" data-id="no"></b><!-- <i class="gone"> -->`, "uses"), ["btn", "btn-primary", "#top"]);
  equal(names("a.tsx", "<a className={on ? \"x y\" : 'z'} iconClass=\"i\" id={\"k\"} />; const id = \"no\"; el.className = 'set';", "uses"), ["x", "y", "z", "i", "#k", "set"]);
  equal(names("a.tsx", "<a className={`a ${on === 'no' ? 'b' : \"\"} c-${n} d`} />", "uses"), ["a", "b", "d"]);
  equal(names("a.tsx", "cn('a', on && 'b', ['c'], { d: on, 'e f': x['no'], g }, t('no'), clsx('h'))", "uses"), ["a", "b", "c", "d", "e", "f", "g", "h"]);
  equal(names("a.ts", "cva('a', { variants: { size: { sm: 'b c' } } }); other('no', { no: 1 });", "uses"), ["a", "b", "c"]);
  equal(names("a.vue", `<a :class="{ on: yes, 'b-c': no }" class="d" /><a :class="[x ? 'e' : '', f]" />`, "uses"), ["on", "b-c", "d", "e"]);
  equal(names("a.svelte", `<a class="a {on ? 'b' : ''}" class:c={on} />`, "uses"), ["a", "b", "c"]);
  equal(names("a.php", `<a class="a <?= $x["no"] ? "b" : 'c' ?> d-<?= $n ?>"><?php echo "<i class=\\"e\\">"; ?>`, "uses"), ["a", "b", "c", "e"]);
});

Deno.test("the name at a place", () => {
  const text = `<b class="btn btn-primary"><style>.btn {}</style>`;
  const found = namesIn("a.html", text);
  equal([nameAt(found, 11), nameAt(found, 18), nameAt(found, text.indexOf(".btn") + 2), nameAt(found, 4)].map((n) => n && `${n.side} ${n.name}`),
    ["use btn", "use btn-primary", "rule btn", undefined]);
});

function project(files: Record<string, string>) {
  const root = Deno.makeTempDirSync();
  for (const [name, text] of Object.entries(files)) {
    Deno.mkdirSync(`${root}/${name}`.replace(/\/[^/]*$/, ""), { recursive: true });
    Deno.writeTextFileSync(`${root}/${name}`, text);
  }
  return root;
}

let id = 0;
async function search(index: ClassUses, query: NameQuery, buffers = {}, turn?: number) {
  const request = ++id;
  let turns = 1;
  let spots;
  while (!(spots = await index.find(request, query, buffers, turn))) turns++;
  return { turns, spots };
}
const uses: NameQuery = { name: "btn", kind: "class", wanted: "uses" };

Deno.test("searches the project both ways, whole names only", async () => {
  const root = project({
    "a.css": ".btn { }\n.btn-primary { }\n", "b.scss": ".x {\r\n  .btn { }\r\n}", "src/a.html": `<a class="btn">\n<a class="btn-primary">`,
    "src/b.tsx": `<a className="btn" id="btn" />`, "node_modules/x/a.html": `<a class="btn">`, "dist/a.html": `<a class="btn">`,
  });
  const index = new ClassUses(root);
  const short = (spots: { path: string; line: number; column: number; length: number; text: string }[]) =>
    spots.map((s) => `${s.path.slice(root.length + 1)}:${s.line}:${s.column}:${s.length} ${s.text}`);
  equal(short((await search(index, uses)).spots), [`src/a.html:1:10:3 <a class="btn">`, `src/b.tsx:1:14:3 <a className="btn" id="btn" />`]);
  equal(short((await search(index, { ...uses, wanted: "rules" })).spots), ["a.css:1:1:3 .btn { }", "b.scss:2:3:3   .btn { }"]);
  equal((await search(index, { ...uses, kind: "id" })).spots.length, 1);
  // Unsaved text wins over the disk, and a saved change is seen at once.
  equal((await search(index, uses, { [`${root}/src/a.html`]: "" })).spots.length, 1);
  Deno.writeTextFileSync(`${root}/src/c.html`, `<a class="btn"><b class="btn">`);
  equal((await search(index, uses)).spots.length, 4);
  // In as many turns as it takes.
  const { turns, spots } = await search(index, uses, {}, 0);
  equal([turns > 1, spots.length], [true, 4]);
});

Deno.test("leaves out what git ignores", async () => {
  const root = project({ ".gitignore": "/made/\n", "made/a.html": `<a class="btn">`, "a.html": `<a class="btn">` });
  await new Deno.Command("git", { args: ["init", "-q", root] }).output();
  equal((await search(new ClassUses(root), uses)).spots.map((s) => s.path), [`${root}/a.html`]);
});
