import { deepStrictEqual as equal } from "node:assert";
import { addEnvironment, addVariable, broken, names, removeEnvironment, removeVariable, renameEnvironment, renameVariable, rows, setSecret, settle, setValue, type Texts } from "./environments.ts";

const OPEN = `{
  // Local.
  "dev": {
    "host": "http://localhost", // The API.
    "token": "a"
  },
  "live": {
    "host": "https://x.example",
    "token": "b"
  }
}
`;
const SECRET = `{
  "dev": {
    "password": "p"
  }
}
`;
const start = settle({ open: OPEN, secret: SECRET, order: { variables: [], environments: [] } });
const row = (t: Texts, name: string) => rows(t).find((r) => r.name === name)!;
const order = (t: Texts) => rows(t).map((r) => r.name);

Deno.test("a value changes only itself", () => {
  equal(setValue(start, row(start, "host"), "dev", "http://a").open, OPEN.replace("http://localhost", "http://a"));
});

Deno.test("private moves a variable, which keeps its place, and back leaves the files as they were", () => {
  const moved = settle(setSecret(start, row(start, "token"), true));
  equal([moved.open.includes("token"), row(moved, "token").values, order(moved)], [false, { dev: "a", live: "b" }, ["host", "token", "password"]]);
  const back = settle(setSecret(moved, row(moved, "token"), false));
  equal([back.open, back.secret], [OPEN, SECRET]);
});

Deno.test("a new variable has no empty value left once it has one", () => {
  const added = settle(addVariable(start, "page"));
  equal([order(added).at(-1), row(added, "page").values], ["page", { $shared: "" }]);
  equal(row(setValue(added, row(added, "page"), "live", "2"), "page").values, { live: "2" });
});

Deno.test("clearing takes a value out, but keeps a variable that has no other", () => {
  equal(row(setValue(start, row(start, "token"), "dev", ""), "token").values, { live: "b" });
  equal(row(setValue(start, row(start, "password"), "dev", ""), "password").values, { dev: "" });
});

Deno.test("renaming and removing", () => {
  const renamed = settle(renameVariable(start, "host", "base"));
  equal([order(renamed), renamed.open], [["base", "token", "password"], OPEN.replaceAll('"host"', '"base"')]);
  equal(names(settle(renameEnvironment(start, "dev", "local"))), ["local", "live"]);
  equal(order(removeVariable(start, "token")), ["host", "password"]);
  equal(names(removeEnvironment(start, "dev")), ["live"]);
  equal(names(settle(addEnvironment(start, "test"))), ["dev", "live", "test"]);
});

Deno.test("files are made from nothing, keep their line endings, and broken ones are told", () => {
  equal(addEnvironment({ open: "", secret: "", order: { variables: [], environments: [] } }, "dev").open, '{\n  "dev": {}\n}\n');
  const windows = { ...start, open: OPEN.replaceAll("\n", "\r\n") };
  equal(/[^\r]\n/.test(setValue(windows, row(windows, "host"), "live", "x").open + addVariable(windows, "n").open), false);
  equal(["", OPEN, "{ a", "[]"].map(broken), [false, false, true, true]);
});

Deno.test("comments beside other lines stay where they are", () => {
  const t = { ...start, order: { variables: ["first", "host", "token"], environments: [] } };
  equal(removeVariable(t, "token").open.includes('"host": "http://localhost" // The API.\n  },'), true);
  equal(setValue(t, { name: "first", secret: false, values: {} }, "dev", "1").open, OPEN.replace('    "host": "http://localhost"', '    "first": "1",\n$&'));
});

Deno.test("objects on one line are changed too", () => {
  const t: Texts = { open: '{ "dev": { "a": "1", "b": "2" } }\n', secret: "", order: { variables: [], environments: [] } };
  equal(rows(removeVariable(t, "a")).map((r) => r.name), ["b"]);
  equal(rows(addVariable(t, "c")).map((r) => r.name), ["a", "b", "c"]);
});
