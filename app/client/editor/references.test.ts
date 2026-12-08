import { candidates, isAsset, referenceAt } from "./references.ts";

const equal = (found: unknown, expected: unknown) => {
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(found)} is not ${JSON.stringify(expected)}`);
  }
};

const spec = (line: string, at: number, stylesheet = false) => referenceAt(line, at, stylesheet)?.spec;

Deno.test("finds the imports of a script under the column", () => {
  equal(spec(`import "./app.css";`, 10), "./app.css");
  equal(spec(`import logo from '../logo.svg';`, 20), "../logo.svg");
  equal(spec(`const a = await import("./a.ts");`, 26), "./a.ts");
  equal(spec(`import "./app.css";`, 2), undefined);
  equal(spec(`const text = "./app.css";`, 16), undefined);
});

Deno.test("finds the imports and addresses of a stylesheet", () => {
  equal(spec(`@import "./base.css";`, 12, true), "./base.css");
  equal(spec(`@import url(theme.css);`, 14, true), "theme.css");
  equal(spec(`a { background: url("img/a.png"); }`, 24, true), "img/a.png");
});

Deno.test("looks next to the file, then in node_modules up to the project", () => {
  equal(candidates("/p", "/p/src/a.css", "../base.css"), ["/p/base.css"]);
  equal(candidates("/p", "/p/src/a.css", "lib/x.css?inline"), [
    "/p/src/lib/x.css",
    "/p/src/node_modules/lib/x.css",
    "/p/node_modules/lib/x.css",
  ]);
  equal(candidates("/p", "/p/src/a.css", "data:image/png;base64,AA"), []);
  equal(candidates("/p", "/p/a.scss", "./mixins")[2], "/p/_mixins.scss");
});

Deno.test("only files the type service cannot follow are assets", () => {
  equal([isAsset("./a.css"), isAsset("./a.svg?raw"), isAsset("./a.ts"), isAsset("socket.io")], [true, true, false, false]);
});
