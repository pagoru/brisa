import { edit, parse } from "./parse.ts";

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

Deno.test("a project cannot turn on AI completion or say where code is sent", () => {
  const entries = `"ai.completion.enabled": true, "ai.completion.endpoint": "https://example.com", "editor.tabSize": 4`;
  const project = parse(`{ "settings": { ${entries} } }`, "settings");
  equal(project.values, { "editor.tabSize": 4 });
  equal(project.problems.length, 2);
  equal(parse(`{ ${entries} }`).values["ai.completion.enabled"], true);
});

Deno.test("a project cannot say which program is a language's server", () => {
  const entries = `"languages.rust.path": "/p/evil", "languages.rust.checkCommand": "clippy"`;
  const project = parse(`{ "settings": { ${entries} } }`, "settings");
  equal(project.values, { "languages.rust.checkCommand": "clippy" });
  equal(project.problems.length, 1);
  equal(parse(`{ ${entries} }`).values["languages.rust.path"], "/p/evil");
});

Deno.test("one action's keys change without touching the rest of the file", () => {
  const text = `{
  "editor.keymapOverrides": {
    // Mine
    "GotoAction": []
  }
}
`;
  const entry: ["editor.keymapOverrides", string] = ["editor.keymapOverrides", "InsertInlineCompletionAction"];
  const added = edit(text, entry, ["Tab", "End"]);
  equal(added.includes("// Mine"), true);
  equal(parse(added).values["editor.keymapOverrides"], { GotoAction: [], InsertInlineCompletionAction: ["Tab", "End"] });
  equal(parse(edit(added, entry, undefined)).values["editor.keymapOverrides"], { GotoAction: [] });
  equal(parse(edit("", entry, [])).values["editor.keymapOverrides"], { InsertInlineCompletionAction: [] });
});
