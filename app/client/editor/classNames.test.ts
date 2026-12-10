import { matchScore, optionsFor, pick, variantPrefix } from "./classNames.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("variant prefix is cut at the last colon outside brackets", () => {
  equal(variantPrefix("md:hover:bg-"), "md:hover:");
  equal(variantPrefix("bg-[color:red]"), "");
  equal(variantPrefix("[&:hover]:underline"), "[&:hover]:");
  equal(variantPrefix("flex"), "");
});

Deno.test("matching is by text, not by skipped letters", () => {
  equal(matchScore("hover:", "hov"), 3);
  equal(matchScore("group-hover:", "hov"), 2);
  equal(matchScore("shadow-olive-50", "hov"), undefined);
  equal(matchScore("flex", ""), 0);
});

const answer = {
  stamp: "s",
  tailwind: { version: "4", names: ["flex", "bg-brand", "btn"], variants: ["hover:", "md:"] },
  sheets: [
    { file: "src/a.css", module: false, imported: true, near: 0, classes: ["btn", "card"] },
    { file: "far/b.css", module: false, imported: false, near: 5, classes: ["btn", "btn-far"] },
  ],
};

Deno.test("project classes come before Tailwind and the nearest sheet wins", () => {
  const options = optionsFor(answer, () => Promise.resolve(null));
  // `btn` is declared by the project, so Tailwind's copy is left out.
  equal(options.filter((o) => o.label === "btn").map((o) => o.returns), ["a.css"]);
  equal(pick(options, "b").map((o) => o.label), ["btn", "bg-brand", "btn-far"]);
  equal(pick(options, "").map((o) => o.label).slice(0, 2), ["btn", "card"]);
});
