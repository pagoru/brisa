import { nextTab, searchActions, selectionQuery, textQuery } from "./everywhere.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const actions = ["New Terminal", "New Temp Project", "Show Statistics", "Open settings.json", "Settings"]
  .map((label) => ({ label, run: () => {} }));
const labels = (query: string) => searchActions(actions, query).map(({ action }) => action.label);

Deno.test("finds actions by their words", () => {
  equal(labels("term"), ["New Terminal"]);
  equal(labels("nt")[0], "New Terminal");
  equal(labels("new temp"), ["New Temp Project"]);
  equal(labels("settings")[0], "Settings");
  equal(labels("").length, actions.length);
});

Deno.test("does not match actions by scattered letters", () => {
  equal(labels("wml"), []);
});

Deno.test("searches text only when it makes sense", () => {
  equal(textQuery("ab", "all"), "");
  equal(textQuery("abc", "all"), "abc");
  equal(textQuery("setup:12", "all"), "");
  equal(textQuery("key: value", "all"), "key: value");
  equal(textQuery("ab", "text"), "ab");
  equal(textQuery("abc", "files"), "");
});

Deno.test("Tab goes round", () => {
  equal(nextTab("all", 1), "files");
  equal(nextTab("all", -1), "text");
});

Deno.test("one line of selected text starts the search, anything else does not", () => {
  equal(selectionQuery("useState"), "useState");
  equal(selectionQuery("a b"), "a b");
  equal(selectionQuery("two\nlines"), "");
  equal(selectionQuery("   "), "");
  equal(selectionQuery(""), "");
  equal(selectionQuery(undefined), "");
});
