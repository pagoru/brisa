import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { language, separatorTag } from "./language.ts";

const assertEquals = (found: unknown, expected: unknown, message = "") => {
  const [a, b] = [JSON.stringify(found), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${message || a} is not ${b}`);
};

const names = tagHighlighter([
  { tag: separatorTag, class: "separator" },
  { tag: t.keyword, class: "keyword" },
  { tag: t.attributeName, class: "header" },
  { tag: t.string, class: "string" },
  { tag: t.propertyName, class: "key" },
  { tag: t.number, class: "number" },
  { tag: t.annotation, class: "variable" },
  { tag: t.comment, class: "comment" },
  { tag: t.meta, class: "directive" },
]);

function colored(text: string) {
  const found: string[] = [];
  highlightTree(language.parser.parse(text), names, (from, to, name) => found.push(`${name} ${text.slice(from, to).trim()}`));
  return found;
}

Deno.test("colors request lines, headers, variables and a JSON body", () => {
  const found = colored(`### Add
# @name add
POST {{host}}/a
Content-Type: application/json

{"n": 1, "s": "{{v}}"}

###
# note`);
  for (
    const expected of [
      "separator ### Add", "directive # @name add", "keyword POST", "variable {{host}}", "header Content-Type",
      "string application/json", 'key "n"', "number 1", 'key "s"', "variable {{v}}", "comment # note",
    ]
  ) assertEquals(found.includes(expected), true, `${expected} in ${found.join(" | ")}`);
});
