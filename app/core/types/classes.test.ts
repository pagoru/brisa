import { classesIn, classesOf, ruleText } from "./stylesheets.ts";
import { Classes, importedSheets } from "./classes.ts";
import { locate } from "./tailwind.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("class names in selectors, not in values", () => {
  equal(classesIn("a.link:hover > .icon-1, #id .x_y"), ["link", "icon-1", "x_y"]);
  equal(classesOf(".a { margin: 0.5em; background: url(a.png) }\n@media (min-width: 1.5em) { .b .c {} }"), ["a", "b", "c"]);
});

Deno.test("SCSS and Less nesting, comments and strings", () => {
  const scss = `/* .no */ // .nope\n.card { &.open { color: red } .title { content: ".str"; } #{$x} { a: b } &-big {} }`;
  equal(classesOf(scss), ["card", "open", "title"]);
  equal(classesOf(".mixin() { a: b }\n.use { .mixin(); }"), ["mixin", "use"]);
});

Deno.test("the rules shown for a class", () => {
  equal(ruleText(".btn { color: red; padding: 1px }\n.x .btn:hover { color: blue }", "btn"),
    ".btn {\n  color: red;\n  padding: 1px;\n}\n\n.x .btn:hover {\n  color: blue;\n}");
});

Deno.test("style imports of a source file", () => {
  const found = importedSheets(`import "./a.css";\nimport s from "../b.module.scss?inline"; import x from "pkg/c.css"`, "/p/src/App.tsx");
  equal([...found], ["/p/src/a.css", "/p/b.module.scss"]);
});

function project(files: Record<string, string>) {
  const root = Deno.makeTempDirSync();
  for (const [name, text] of Object.entries(files)) {
    Deno.mkdirSync(`${root}/${name}`.replace(/\/[^/]*$/, ""), { recursive: true });
    Deno.writeTextFileSync(`${root}/${name}`, text);
  }
  return root;
}

Deno.test("stylesheets near the file rank first and imported ones are marked", async () => {
  const root = project({
    "app/src/a.css": ".near {}", "app/src/b.css": ".other {}", "lib/c.css": ".far {}", "node_modules/x/d.css": ".hidden {}",
    "app/src/App.tsx": `import "./a.css"`,
  });
  const answer = await new Classes(root, () => undefined).list(`${root}/app/src/App.tsx`);
  equal(answer.tailwind ?? null, null);
  equal(answer.sheets!.map((s) => [s.file, s.imported, s.near]).sort(), [["app/src/a.css", true, 0], ["app/src/b.css", false, 0], ["lib/c.css", false, 3]]);
  equal((await new Classes(root, () => undefined).list(`${root}/app/src/App.tsx`, answer.stamp)).same, true);
});

Deno.test("Tailwind is found from the nearest package, and skipped when not set up", () => {
  const pkg = (v: string) => JSON.stringify({ version: v });
  const root = project({
    "node_modules/tailwindcss/package.json": pkg("4.1.0"),
    "web/package.json": "{}", "web/src/index.css": '@import "tailwindcss";',
    "api/package.json": "{}", "api/src/x.css": ".x {}",
  });
  const sheets = new Classes(root, () => undefined).sheets.all();
  equal(locate(`${root}/web/src/App.tsx`, root, sheets)?.entry, `${root}/web/src/index.css`);
  equal(locate(`${root}/api/src/App.tsx`, root, sheets), undefined);
});
