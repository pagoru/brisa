import { migrate, STEPS, type Step, VERSION } from "./migrations.ts";
import { edit, parse } from "./parse.ts";
import { keys } from "./schema.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

/** a became b in 2 and c in 4, in other units; gone went in 3; two names became one in 3. */
const steps: Step[] = [
  { version: 2, moves: [{ from: "a", to: "b" }] },
  { version: 3, moves: [{ from: "gone" }, { from: "x", to: "z" }, { from: "y", to: "z" }] },
  { version: 4, moves: [{ from: "b", to: "c", value: (s) => (typeof s === "number" ? s * 1000 : undefined) }] },
];
const moved = (text: string) => {
  const { version, ...rest } = JSON.parse(migrate(text, steps).text);
  return { version, ...rest };
};

Deno.test("the steps go up by one and lead to settings that exist, and no retired name is used again", () => {
  equal(STEPS.map((step) => step.version), STEPS.map((_, i) => i + 2));
  const moves = STEPS.flatMap((step) => step.moves);
  const from = moves.map((move) => move.from);
  equal(from.length, new Set(from).size);
  const names = keys as string[];
  equal(from.filter((name) => names.includes(name)), []);
  equal(moves.filter(({ to }) => to !== undefined && !names.includes(to) && !from.includes(to)), []);
});

Deno.test("a file without a version moves to the current one and keeps comments, order and unknown names", () => {
  const { text, renamed } = migrate(`{
  // Mine
  "$schema": "./settings.schema.json",
  "future.thing": { "x": 1 },
  // Slow computer
  "debug.previewWorker": false, // off
  "preview.quality": 90,
  "editor.tabSize": 4
}
`);
  equal(renamed, true);
  equal(text, `{
  // Mine
  "$schema": "./settings.schema.json",
  "version": ${VERSION},
  "future.thing": { "x": 1 },
  // Slow computer
  "preview.worker": false, // off
  "editor.tabSize": 4
}
`);
  equal(migrate(text), { text, renamed: false });
});

Deno.test("removing a setting keeps the comments of the lines around it", () => {
  const start = `{\n  "version": ${VERSION},\n`;
  equal(migrate(`{\n  "a.b": 1, // one\n  "registry.delay": 5, // gone\n  // two\n  "c.d": 2 // three\n}\n`).text,
    `${start}  "a.b": 1, // one\n  // two\n  "c.d": 2 // three\n}\n`);
  equal(migrate(`{\n  "a.b": 1, // one\n  "registry.delay": 5 // gone\n  // end\n}\n`).text,
    `${start}  "a.b": 1 // one\n  // end\n}\n`);
  equal(migrate(`{\n  "a.b": 1,\n  "registry.delay": 5,\n}\n`).text, `${start}  "a.b": 1\n}\n`);
  for (const text of [`{ "registry.delay": 5 }`, `{\n  "registry.delay": 5\n}\n`, `{ "registry.delay": 5, "registry.cache": "" }`]) {
    equal(JSON.parse(migrate(text).text), { version: VERSION });
  }
});

Deno.test("a file with nothing to rename only gets the version", () => {
  equal(migrate(`{}`).renamed, false);
  equal(parse(migrate(`{}`).text).version, VERSION);
  equal(migrate(`{\n  "editor.tabSize": 4\n}\n`), { text: `{\n  "version": ${VERSION},\n  "editor.tabSize": 4\n}\n`, renamed: false });
  equal(migrate("{\r\n  \"editor.tabSize\": 4\r\n}\r\n").text.includes(`"version": ${VERSION},\r\n`), true);
});

Deno.test("text that is not a JSON object is left alone", () => {
  for (const text of ["", " \n", "[1]", `{ "preview.quality": `]) equal(migrate(text), { text, renamed: false });
});

Deno.test("steps chain, also from the middle", () => {
  equal(moved(`{ "a": 2, "gone": 1 }`), { version: 4, c: 2000 });
  equal(moved(`{ "version": 2, "b": 2 }`), { version: 4, c: 2000 });
  equal(moved(`{ "a": "wrong" }`), { version: 4 });
});

Deno.test("a newer name wins, unless an older Brisa wrote the old one after the migration", () => {
  equal(moved(`{ "a": 1, "c": 5 }`), { version: 4, c: 5 });
  equal(moved(`{ "a": 1, "b": 2 }`), { version: 4, c: 2000 });
  equal(moved(`{ "version": 4, "c": 5, "b": 2 }`), { version: 4, c: 2000 });
  equal(moved(`{ "b": 2, "version": 4, "c": 5 }`), { version: 4, c: 2000 });
  equal(moved(`{ "x": 1, "y": 2 }`), { version: 4, z: 2 });
  equal(moved(`{ "a": 1, "a": 3 }`), { version: 4, c: 3000 });
});

Deno.test("the file of a newer Brisa keeps its version and all it holds", () => {
  const text = `{ "version": 99, "editor.tabSize": 4, "appearance.theme": "neon", "editor.fontSizes": [1] }`;
  equal(migrate(text), { text, renamed: false });
  const { values, problems, version } = parse(text);
  equal([values, version], [{ "editor.tabSize": 4 }, 99]);
  // The value and the name are news, not mistakes.
  equal(problems.map((p) => p.note), [true, true]);
  equal(JSON.parse(edit(text, "editor.tabSize", 2)), { ...JSON.parse(text), "editor.tabSize": 2 });
});

Deno.test("a name nobody knows is a note, a misspelled one a problem", () => {
  const { problems } = parse(`{ "future.thing": 1, "editor.fontSzie": 14, "editor.tabsize": 2, "version": "2" }`);
  equal(problems.map((p) => !!p.note), [true, false, false, false]);
  equal(problems[1].message, 'Unknown setting "editor.fontSzie". Did you mean "editor.fontSize"?');
  equal(problems[3].message.startsWith("version must be"), true);
});

Deno.test("a project's old names are read without rewriting its file", () => {
  const project = parse(`{ "settings": { "debug.previewWorker": false, "registry.delay": 5 } }`, "settings");
  equal(project.values, { "preview.worker": false });
  equal(project.problems.map((p) => p.note), [true, true]);
  const both = parse(`{ "settings": { "preview.worker": true, "debug.previewWorker": false } }`, "settings");
  equal([both.values, both.problems], [{ "preview.worker": true }, []]);
});

Deno.test("reading a file gives what it gives once migrated", () => {
  for (const version of ["", `"version": 2, `]) {
    const text = `{ ${version}"debug.previewWorker": false, "preview.worker": true, "preview.quality": 3 }`;
    equal(parse(text).values, parse(migrate(text).text).values);
  }
});
