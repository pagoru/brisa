import { assertEquals } from "jsr:@std/assert";
import { fromParts, matches, parseIssue, parts, parseTemplate, setField, sorted, withBody, write } from "./parse.ts";

const TEMPLATE = `---
id: "0000"
type: bug            # bug | feature
priority: p2         # p0 blocker | p1
summary: One line.
created: YYYY-MM-DD
---

## Description

What is wrong.

## Steps

1. (bugs only)
`;

const issue = (id: string, priority: string, status = "open") =>
  parseIssue({ path: `open/${id}-x.md`, text: `---\nid: "${id}"\ntype: bug\npriority: ${priority}  # p0 | p1\nstatus: ${status}\nsummary: "Tabs: lost"\n---\n\n## Description\n\nThe p1 text.\n` });

Deno.test("reads the fields, their choices and the sections of a template", () => {
  const { fields, sections } = parseTemplate(TEMPLATE);
  assertEquals(fields.map((f) => [f.name, f.value, f.choices]), [
    ["id", "0000", []],
    ["type", "bug", ["bug", "feature"]],
    ["priority", "p2", ["p0", "p1"]],
    ["summary", "One line.", []],
    ["created", "YYYY-MM-DD", []],
  ]);
  assertEquals(sections.map((s) => [s.title, s.bugsOnly]), [["Description", false], ["Steps", true]]);
});

Deno.test("what is written reads back the same", () => {
  const summary = 'Fix: the "tab" # bar';
  const text = write(parseTemplate(TEMPLATE), { type: "feature", priority: "p1", summary, created: "2026-12-22" }, { Description: "Text" });
  const read = parseIssue({ path: "", text });
  assertEquals(read.fields, { id: "", type: "feature", priority: "p1", summary, created: "2026-12-22" });
  assertEquals(read.body, "## Description\n\nText\n\n## Steps\n\nn/a");
  assertEquals(parseIssue({ path: "", text: setField(text, "summary", "$& new") }).fields.summary, "$& new");
  assertEquals(parseIssue({ path: "", text: setField(text, "resolution", "PR #1") }), { ...read, text: setField(text, "resolution", "PR #1"), fields: { ...read.fields, resolution: "PR #1" } });
  assertEquals(parseIssue({ path: "", text: withBody(text, "Other") }).body, "Other");
});

Deno.test("orders open ones as agents pick them, and closed ones from the newest", () => {
  const list = [issue("0003", "p2"), issue("0001", "p2"), issue("0002", "p1")];
  assertEquals(sorted(list, "open").map((i) => i.id), ["0002", "0001", "0003"]);
  assertEquals(sorted(list, "done").map((i) => i.id), ["0003", "0002", "0001"]);
});

Deno.test("a priority in the filter is the field, not the text", () => {
  assertEquals([matches(issue("0001", "p2"), "p1"), matches(issue("0001", "p2"), "tabs P2 bug"), matches(issue("0001", "p2"), "tabs feature")], [false, true, false]);
});

Deno.test("a body splits into boxes and goes back as it was", () => {
  const body = "Intro.\n\n## Description\n\nText.\n\n![screenshot](../images/a-screenshot.png)\n\n## Notes\n\nn/a";
  assertEquals(parts(body).map((p) => p.title), ["", "Description", "Notes"]);
  assertEquals(fromParts(parts(body)), body);
});
