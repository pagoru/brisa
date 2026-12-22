import { hexOf, toneOf } from "./projectColors.ts";
import { edit, parse } from "./settings/parse.ts";
import { merge, pathOf, type Fetched } from "./sync/merge.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};
const KEY = "appearance.projectColors";
const json = (colors?: object, rest: object = {}) => JSON.stringify({ version: 2, ...rest, ...(colors && { [KEY]: colors }) });

Deno.test("a picked color survives the way to a tone and back", () => {
  for (const hex of ["#3574f0", "#a877e0", "#c9703f", "#808080", "#5fa463"]) equal(hexOf(toneOf(hex)), hex);
});

Deno.test("black and white are pulled in, and gray has no color", () => {
  equal([toneOf("#000000").lift, toneOf("#ffffff").lift], [-0.25, 0.25]);
  equal(toneOf("#777777").saturation < 0.01, true);
});

Deno.test("only lists of one to four hex colors count", () => {
  const { values, problems } = parse(json({ a: ["#112233"], b: [], c: ["red"], d: "#112233", e: Array(5).fill("#112233") }));
  equal(values[KEY], { a: ["#112233"] });
  equal(problems.length, 4);
});

Deno.test("one project is set and reset without the others", () => {
  const both = edit(edit("", [KEY, "a"], ["#112233"]), [KEY, "b.c"], ["#445566"]);
  equal(parse(both).values[KEY], { a: ["#112233"], "b.c": ["#445566"] });
  equal(parse(edit(both, [KEY, "a"], undefined)).values[KEY], { "b.c": ["#445566"] });
});

const merged = (over: Partial<Fetched>) => {
  const result = merge({ local: null, base: null, theirs: null, head: "x", first: false, ourChanges: [], theirChanges: [], ...over });
  if (result.kind !== "merged") throw new Error(result.kind);
  return { colors: parse(result.text!).values[KEY], conflicts: result.conflicts };
};

Deno.test("two computers can change different projects", () => {
  const { colors, conflicts } = merged({
    base: json({ old: ["#000000"] }),
    local: json({ old: ["#000000"], here: ["#112233"] }),
    theirs: json({ "there.io": ["#445566"] }),
  });
  equal(colors, { here: ["#112233"], "there.io": ["#445566"] });
  equal(conflicts, []);
});

Deno.test("the first colors of the other computer arrive too", () => {
  const { colors } = merged({ base: json(), local: json(undefined, { "editor.tabSize": 4 }), theirs: json({ a: ["#445566"] }) });
  equal(colors, { a: ["#445566"] });
});

Deno.test("the newer change of the same project wins and is noted", () => {
  const [base, local, theirs] = [json({ a: ["#000000"] }), json({ a: ["#111111"] }), json({ a: ["#222222"] })];
  const { colors, conflicts } = merged({
    base, local, theirs,
    ourChanges: [{ time: 20, before: base, after: local }],
    theirChanges: [{ time: 10, before: base, after: theirs }],
  });
  equal(colors, { a: ["#111111"] });
  equal(conflicts.map((c) => [pathOf(c.key), c.other, c.winner]), [[[KEY, "a"], ["#222222"], "here"]]);
});
