import { Text } from "@codemirror/state";
import type { Manifest } from "../backend.ts";
import { applyEdits } from "../editor/rename.ts";
import { LspClient } from "./client.ts";
import { applyTextEdits, editsByFile, placeOf, PLACEHOLDER, toCompletions, toHover, toOffset, toPath, toPlan, toProblems, toUri } from "./convert.ts";
import { cargoProjects, serverFor, servers } from "./servers.ts";
import { toNames } from "./tokens.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const range = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });

Deno.test("answers reach who asked, in any order, and errors are thrown", async () => {
  const sent: any[] = [];
  const client = new LspClient((m) => sent.push(JSON.parse(m)), () => {});
  const first = client.request("a", {});
  const second = client.request("b", {});
  const third = client.request("c", {}).catch((e) => e.message);
  client.receive(JSON.stringify({ id: sent[1].id, result: 2 }));
  client.receive(JSON.stringify({ id: sent[0].id, result: 1 }));
  client.receive(JSON.stringify({ id: sent[2].id, error: { code: 1, message: "no" } }));
  equal([await first, await second, await third], [1, 2, "no"]);
});

Deno.test("the server's own questions get an answer, so it goes on", () => {
  const sent: any[] = [];
  const heard: string[] = [];
  const client = new LspClient((m) => sent.push(JSON.parse(m)), (method) => heard.push(method));
  client.receive(JSON.stringify({ id: 7, method: "workspace/configuration", params: { items: [{}, {}] } }));
  client.receive(JSON.stringify({ id: "x", method: "window/workDoneProgress/create", params: {} }));
  client.receive(JSON.stringify({ id: 8, method: "other/thing", params: {} }));
  client.receive(JSON.stringify({ method: "$/progress", params: {} }));
  equal(sent.map((m) => [m.id, m.result, m.error?.code]), [[7, [null, null], undefined], ["x", null, undefined], [8, undefined, -32601]]);
  equal(heard, ["$/progress"]);
});

Deno.test("a server that ends leaves nobody waiting", async () => {
  const client = new LspClient(() => {}, () => {});
  const asked = client.request("a", {}).catch((e) => e.message);
  client.close("gone");
  equal([await asked, await client.request("b", {}).catch((e) => e.message)], ["gone", "gone"]);
});

Deno.test("paths survive the trip through an address", () => {
  for (const path of ["/p/src/main.rs", "/p/with space/ñ#1.rs", "C:/p/a.rs"]) equal(toPath(toUri(path)), path);
  equal(toPath("file:///c%3A/p/a.rs"), "c:/p/a.rs");
});

Deno.test("problems take places from the text, and stay inside it", () => {
  const doc = Text.of(["fn main() {", "  x", "}"]);
  const found = toProblems([
    { range: range(1, 2, 3), severity: 1, message: "no x" },
    { range: range(9, 0, 4), severity: 2, message: "past the end" },
    { range: range(0, 0, 2), severity: 4, message: "a hint" },
  ], doc);
  equal(found.map((p) => [p.from, p.to, p.line, p.error]), [[14, 15, 2, true], [doc.length, doc.length, 10, false]]);
  equal(toOffset(doc, { line: 1, character: 99 }), 15);
});

Deno.test("a hover splits into signature and docs", () => {
  equal(toHover({ value: "```rust\nstd::vec\n```\n\n```rust\npub fn len(&self) -> usize\n```\n\n---\n\nHow many.\n\n```\nx\n```" }), {
    code: "std::vec\npub fn len(&self) -> usize",
    docs: "How many.\n\n```\nx\n```",
  });
});

Deno.test("completions keep the server's order and what it inserts", () => {
  const found = toCompletions([
    { label: "b", sortText: "2" },
    { label: "println!(…)", filterText: "println!", sortText: "1", kind: 3, textEdit: { newText: "println!()", range: range(0, 0, 3) } },
  ]);
  equal(found.map((c) => [c.label, c.shown, c.insert]), [["println!", "println!(…)", "println!()"], ["b", "b", "b"]]);
});

Deno.test("a rename becomes changes of the old name, shorthand fields included", () => {
  const text = "struct P { a: u8 }\nlet a = 1; P { a }\np.a;\n";
  const files = editsByFile({
    changes: {
      "file:///p/m.rs": [
        { range: range(0, 11, 12), newText: PLACEHOLDER },
        { range: range(1, 15, 15), newText: `${PLACEHOLDER}: ` },
        { range: range(2, 2, 3), newText: PLACEHOLDER },
      ],
    },
  });
  if ("error" in files) throw new Error(files.error);
  const plan = toPlan("a", files, new Map([["/p/m.rs", text]]), () => true);
  if ("error" in plan) throw new Error(plan.error);
  equal(applyEdits(text, plan.edits, "a", "b"), "struct P { b: u8 }\nlet a = 1; P { b: a }\np.b;\n");
});

Deno.test("a rename that cannot be shown whole is refused", () => {
  const files = new Map([["/p/m.rs", [{ range: range(0, 0, 3), newText: "something else" }]]]);
  equal("error" in toPlan("a", files, new Map([["/p/m.rs", "abc"]]), () => true), true);
  const fine = new Map([["/lib/m.rs", [{ range: range(0, 0, 1), newText: PLACEHOLDER }]]]);
  equal("error" in toPlan("a", fine, new Map([["/lib/m.rs", "a"]]), () => false), true);
  equal("error" in editsByFile({ documentChanges: [{ kind: "rename" }] }), true);
});

Deno.test("Rust: one project per workspace, and its own words", () => {
  const manifest = (dir: string, content: string): Manifest => ({ dir, name: "Cargo.toml", content });
  equal(
    cargoProjects([manifest("/p", "[workspace]\n"), manifest("/p/a", "[package]"), manifest("/q/b", "[package]"), manifest("/q/b/c", "[package]")]),
    ["/p/Cargo.toml", "/q/b/Cargo.toml", "/q/b/c/Cargo.toml"],
  );
  const { isName } = serverFor("/p/a.rs")!;
  equal(["new", "fn", "_", "größe", "1a", "_x"].map(isName), [true, false, false, true, false, true]);
  equal(serverFor("/p/a.ts"), undefined);
});

Deno.test("PHP: Intelephense is told the version of the project when it asks", () => {
  const php = servers.find((s) => s.id === "php")!;
  const sent: any[] = [];
  const told = (version: string, found = "") => {
    const setting = ((key: string) => (key === "languages.php.version" ? version : undefined)) as any;
    const client = new LspClient((m) => sent.push(JSON.parse(m)), () => {}, (section) => php.configuration!(section, setting, found));
    client.receive(JSON.stringify({ id: 1, method: "workspace/configuration", params: { items: [{ section: "intelephense" }, { section: "files" }, {}] } }));
    return sent.pop().result;
  };
  equal(told("8.3.0").slice(1), [null, null]);
  equal(told("", "8.2.1")[0].environment, { phpVersion: "8.2.1" });
  equal(told("8.3.0", "8.2.1")[0].environment.phpVersion, "8.3.0");
  equal("environment" in told("")[0], false);
  equal(["*.php", "*.module", "*.inc", "*.install"].every((one) => told("")[0].files.associations.includes(one)), true);
});

Deno.test("PHP: also the files of Drupal and older projects", () => {
  for (const name of ["a.php", "a.phtml", "a.inc", "my.module", "a.install", "A.INC"]) equal(serverFor(`/p/${name}`)?.id, "php");
  for (const name of [".profile", "php", "a.include", "module", "go.mod"]) equal(serverFor(`/p/${name}`), undefined);
});

Deno.test("what the server says of names becomes the kinds of a scheme", () => {
  const doc = Text.of(["fn run(mut a: T)", "  Kind::One; x"]);
  const legend = { tokenTypes: ["function", "parameter", "enumMember", "interface", "comment", "enum"], tokenModifiers: ["declaration", "mutable", "documentation"] };
  const data = [0, 3, 3, 0, 1, 0, 8, 1, 1, 3, 0, 3, 1, 3, 0, 1, 2, 4, 5, 0, 0, 6, 3, 2, 0, 0, 5, 1, 4, 0, 5, 0, 4, 0, 0];
  const names = (rust: boolean) => toNames(data, legend, doc, rust).map(({ from, to, roles }) => `${doc.sliceString(from, to)}:${roles.join("+")}`);
  equal(names(true), [
    "run:function", "a:parameter+reassignedParameter", "T:className+interface+trait", "Kind:className+enum", "One:property+staticField+enumMember",
  ]);
  equal(names(false)[2], "T:className+interface");
  equal(toNames([0, 0, 2, 0, 4], legend, doc), []);
});

Deno.test("formatting edits are applied together, with the file's line endings", () => {
  const edit = (from: [number, number], to: [number, number], newText: string) =>
    ({ range: { start: { line: from[0], character: from[1] }, end: { line: to[0], character: to[1] } }, newText });
  // Out of order, two at one place, and one past the end.
  equal(applyTextEdits("a  b\nc\n", [edit([1, 0], [1, 1], "d"), edit([0, 1], [0, 3], " "), edit([0, 0], [0, 0], "x"), edit([0, 0], [0, 0], "y")]), "xya b\nd\n");
  equal(applyTextEdits("a\r\nb\r\n", [edit([0, 0], [9, 0], "a {\n}\nb")]), "a {\r\n}\r\nb\r\n");
  equal(placeOf("a\r\nbc", 4), { line: 1, character: 1 });
  let refused = false;
  try {
    applyTextEdits("abc", [edit([0, 0], [0, 2], ""), edit([0, 1], [0, 3], "")]);
  } catch {
    refused = true;
  }
  equal(refused, true);
});
