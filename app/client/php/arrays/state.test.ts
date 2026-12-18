import type { CompletionResult } from "@codemirror/autocomplete";
import { joined } from "./join.ts";
import { namesIn } from "./names.ts";
import { State, type Question } from "./state.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};
const MAIN = "<?php one()[''];";
const ask = (state: State, more: Partial<Question> = {}) => {
  const question: Question = { kind: "suggest", root: "/p", path: "/p/a.php", text: MAIN, offset: MAIN.indexOf("''") + 1, open: {}, texts: {}, ...more };
  const { found, missing } = state.answer(question);
  return [(found as { options: { label: string }[] } | null)?.options.map((it) => it.label) ?? null, missing];
};
const file = (path: string, text: string) => ({ path, stamp: text, ...namesIn(text) });

Deno.test("asks for the files it needs, one step after another", () => {
  const ONE = "<?php function one() { return two(); }", TWO = "<?php function two() { return ['deep' => 1]; }";
  const state = new State();
  const index = { changed: [file("/p/1.php", ONE), file("/p/2.php", TWO), file("/p/3.php", "<?php function three() {}")], gone: [] };
  equal(ask(state, { index }), [null, ["/p/1.php"]]);
  equal(ask(state, { texts: { "/p/1.php": ONE } }), [null, ["/p/2.php"]]);
  equal(ask(state, { texts: { "/p/2.php": TWO } }), [["deep"], []]);
  // Kept for the next question.
  equal(ask(state), [["deep"], []]);
  // Unsaved text wins over the disk, and goes with its editor.
  equal(ask(state, { open: { "/p/2.php": TWO.replace("deep", "typed") } }), [["typed"], []]);
  equal(ask(state), [["deep"], []]);
  equal(ask(state, { texts: { "/p/2.php": TWO } }), [["deep"], []]);
  // A changed file is read again; a deleted one is not asked for.
  equal(ask(state, { index: { changed: [file("/p/2.php", `${TWO} `)], gone: [] } }), [null, ["/p/2.php"]]);
  equal(ask(state, { index: { changed: [], gone: ["/p/2.php"] } }), [null, []]);
  // One that cannot be read is not asked for twice.
  equal(ask(state, { index: { changed: [file("/p/2.php", TWO)], gone: [] }, texts: { "/p/2.php": null } }), [null, []]);
});

Deno.test("closing an unsaved buffer restores the latest disk names, including a deletion", () => {
  const state = new State(), path = "/p/b.php";
  const old = "<?php function one() { return ['old' => 1]; }";
  const edit = old.replace("one", "renamed");
  const fresh = old.replace("old", "new");
  const index = (code: string) => ({ changed: [file(path, code)], gone: [] });
  const gone = { changed: [], gone: [path] };
  equal(ask(state, { index: index(old), open: { [path]: edit } }), [null, []]);
  equal(ask(state, { index: index(fresh), open: { [path]: edit } }), [null, []]);
  equal(ask(state), [null, [path]]);
  equal(ask(state, { texts: { [path]: fresh } }), [["new"], []]);
  equal(ask(state, { open: { [path]: old } }), [["old"], []]);
  equal(ask(state, { index: gone, open: { [path]: old } }), [["old"], []]);
  equal(ask(state), [null, []]);
  equal(ask(state, { open: { [path]: fresh } }), [["new"], []]);
  equal(ask(state), [null, []]);
});

Deno.test("a common method name cannot trigger unbounded reads", () => {
  const state = new State();
  const code = "<?php class Store { function get($args) { return $args['']; } }";
  const changed = Array.from({ length: 1000 }, (_, i) => file("/p/" + i + ".php", "<?php $s->get(['id' => 1]);"));
  const [, missing] = ask(state, { text: code, offset: code.indexOf("''") + 1, index: { changed, gone: [] } });
  if (!missing?.length || missing.length > 12) throw new Error("Too many candidate files");
});

Deno.test("the server's suggestions and ours join without duplicates", () => {
  const server: CompletionResult = { from: 5, options: [{ label: "'id'" }, { label: "name()" }, { label: "other" }] };
  const ours = { from: 5, options: [{ label: "id" }, { label: "name" }, { label: "mine" }] };
  equal(joined(server, ours).options.map((it) => it.label), ["mine", "'id'", "name()", "other"]);
  equal(joined(null, ours), ours);
  equal(joined(server, { from: 5, options: [{ label: "id" }] }), server);
  const merged = joined({ from: 4, options: [{ label: "'id'", info: "from PHP" }, { label: "id" }] },
    { from: 5, options: [{ label: "id", returns: "int" }] }, true);
  equal(merged, { from: 5, options: [{ label: "id", info: "from PHP", returns: "int" }] });
  let from = 0;
  const moved = joined({ from: 7, options: [{ label: "x", apply: (_view, _it, at) => void (from = at) }] }, ours);
  equal(moved.from, 5);
  (moved.options.at(-1)!.apply as (...args: unknown[]) => void)(null, null, 5, 9);
  equal(from, 7);
});
