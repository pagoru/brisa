import { parse } from "./parse.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("keymap overrides keep the good entries and report the rest where they are", () => {
  const text = `{
  "editor.keymapOverrides": {
    "CommentByLineComment": ["Mod-/", "Mod--"],
    "GotoAction": [],
    "FindUsages": "Mod-g",
    "RunAnything": [],
    "GotoFile": ["Hyper-r"],
    "Replace": 3
  }
}`;
  const { values, problems } = parse(text);
  equal(values["editor.keymapOverrides"], {
    CommentByLineComment: ["Mod-/", "Mod--"],
    GotoAction: [],
    FindUsages: ["Mod-g"],
  });
  equal(problems.map((p) => p.line), [6, 7, 8]);
  equal(problems[0].message.startsWith('Unknown action "RunAnything"'), true);
});

Deno.test("keymap overrides must be an object", () => {
  const { values, problems } = parse(`{ "editor.keymapOverrides": ["Mod-k"] }`);
  equal(values["editor.keymapOverrides"], undefined);
  equal(problems.length, 1);
});
