import { applied, namesIn } from "../../core/types/classText.ts";
import { utilityBlock } from "../../core/types/stylesheets.ts";
import { tailwindMarks } from "./tailwindMarks.ts";

const assertEquals = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const sheet = `@utility p-card {
  @apply p-5;
}
.a { @apply hover:p-card text-(--head) !important; }
/* @apply no; */`;

const marked = (text: string) => tailwindMarks(text).map((m) => [text.slice(m.from, m.to), m.kind]);

Deno.test("colors utility names, classes, variants and variables", () => {
  assertEquals(marked(sheet), [
    ["@utility", "keyword"], ["p-card", "name"], ["@apply", "keyword"], ["p-5", "utility"], ["@apply", "keyword"], ["hover:", "variant"], ["p-card", "utility"],
    ["text-(", "utility"], ["--head", "variable"], [")", "utility"],
  ]);
});

Deno.test("a quoted value keeps its semicolon and spaces", () => {
  assertEquals(applied("@apply after:content-['; '] flex;\ncolor: red;").map((a) => a.token), ["after:content-['; ']", "flex"]);
});

Deno.test("@utility is a rule and @apply uses it", () => {
  const { rules, uses } = namesIn("app.css", sheet);
  assertEquals(rules.map((r) => r.name), ["p-card", "a"]);
  assertEquals(uses.map((u) => u.name), ["p-5", "p-card", "text-(--head)"]);
  assertEquals(namesIn("a.html", `<p class="md:p-card flex">`).uses.map((u) => u.name), ["p-card", "flex"]);
});

Deno.test("the block of a utility, with its line", () => {
  assertEquals(utilityBlock(`\n${sheet}`, "p-card"), { code: "@utility p-card {\n  @apply p-5;\n}", line: 2 });
});
