import { VERSION } from "../settings/migrations";
import { merge, type Fetched } from "./merge";

const json = (values: object) => JSON.stringify(values, null, 2);

const fetched = (over: Partial<Fetched>): Fetched => ({
  local: null,
  base: null,
  theirs: null,
  head: "abc",
  first: false,
  ourChanges: [],
  theirChanges: [],
  ...over,
});

function equal(actual: unknown, expected: unknown) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} is not ${b}`);
}

function merged(over: Partial<Fetched>) {
  const result = merge(fetched(over));
  if (result.kind !== "merged") throw new Error(result.kind);
  const { version, ...values } = JSON.parse(result.text!.replace(/\/\/.*/g, ""));
  return { version, values, text: result.text!, conflicts: result.conflicts };
}

Deno.test("keeps changes made on one side, including resets", () => {
  const base = json({ "editor.tabSize": 2, "editor.wordWrap": true });
  const result = merged({
    base,
    local: json({ "editor.tabSize": 4, "editor.wordWrap": true }),
    theirs: json({ "editor.tabSize": 2, "editor.fontSize": 15 }),
  });
  equal(result.values, { "editor.tabSize": 4, "editor.fontSize": 15 });
  equal(result.conflicts, []);
});

Deno.test("the newer change wins a conflict", () => {
  const [base, local, theirs] = [2, 4, 8].map((n) => json({ "editor.tabSize": n }));
  const at = (theirTime: number) =>
    merged({
      base,
      local,
      theirs,
      ourChanges: [{ time: 20, before: base, after: local }],
      theirChanges: [{ time: theirTime, before: base, after: theirs }],
    });
  equal(at(10).values, { "editor.tabSize": 4 });
  equal(at(10).conflicts, [{ key: "editor.tabSize", kept: 4, other: 8, winner: "here" }]);
  equal(at(30).values, { "editor.tabSize": 8 });
});

Deno.test("on first connection the repository wins, and local comments stay", () => {
  const result = merged({
    first: true,
    local: '{\n  // mine\n  "editor.tabSize": 4,\n  "editor.wordWrap": true\n}',
    theirs: json({ "editor.tabSize": 8 }),
  });
  equal(result.values, { "editor.tabSize": 8, "editor.wordWrap": true });
  equal(result.text.includes("// mine"), true);
  equal(result.conflicts.length, 1);
});

Deno.test("takes the incoming file as is when this one did not change", () => {
  const base = json({ "editor.tabSize": 2 });
  const theirs = `{\n  // from the other computer\n  "version": ${VERSION},\n  "editor.tabSize": 4\n}`;
  equal(merged({ base, local: base, theirs }).text, theirs);
});

Deno.test("does not apply invalid files, but keeps unknown names", () => {
  equal(merge(fetched({ theirs: "{ nope", local: "{}" })).kind, "invalid");
  equal(merge(fetched({ theirs: json({ "editor.tabSize": 99 }), local: "{}" })).kind, "invalid");
  equal(merge(fetched({ theirs: "[]", local: "{}" })).kind, "invalid");
  equal(merged({ theirs: json({ "from.the.future": 1 }) }).values, { "from.the.future": 1 });
  equal(merge(fetched({ theirs: "{}", local: "{ nope" })).kind, "broken");
});

Deno.test("a setting renamed on one computer and changed on the other is one setting", () => {
  const base = json({ "debug.previewWorker": true, "preview.quality": 80 });
  const renamed = json({ version: VERSION, "preview.worker": true });
  const older = json({ "debug.previewWorker": false, "preview.quality": 80 });
  for (const sides of [{ local: renamed, theirs: older }, { local: older, theirs: renamed }]) {
    const result = merged({ base, ...sides });
    equal([result.version, result.values, result.conflicts], [VERSION, { "preview.worker": false }, []]);
  }
});

Deno.test("an older Brisa that writes the old name into a migrated file is heard", () => {
  const base = json({ version: VERSION, "preview.worker": true });
  const result = merged({ base, local: base, theirs: json({ version: VERSION, "preview.worker": true, "debug.previewWorker": false }) });
  equal(result.values, { "preview.worker": false });
});

Deno.test("the settings of a newer Brisa are applied and kept, and the version never goes down", () => {
  const base = json({ version: VERSION, "editor.tabSize": 2 });
  const theirs = json({ version: 99, "editor.tabSize": 2, "appearance.theme": "neon", "new.thing": 1 });
  const local = json({ version: VERSION, "editor.tabSize": 4 });
  const expected = { "editor.tabSize": 4, "appearance.theme": "neon", "new.thing": 1 };
  const incoming = merged({ base, local, theirs });
  equal([incoming.version, incoming.values, incoming.conflicts], [99, expected, []]);
  const outgoing = merged({ base, local: theirs, theirs: local });
  equal([outgoing.version, outgoing.values, outgoing.conflicts], [99, expected, []]);
});
