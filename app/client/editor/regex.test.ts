import { explain, parseRegex } from "./regex";

const same = (found: unknown, expected: unknown) => {
  const [a, b] = [JSON.stringify(found, null, 1), JSON.stringify(expected, null, 1)];
  if (a !== b) throw new Error(`${a}\nis not\n${b}`);
};

const colors = (source: string) => parseRegex(source).tokens.map((t) => `${source.slice(t.from, t.to)}=${t.kind}`);

const steps = (source: string) =>
  explain(parseRegex(source), source.length).map((s) => `${"  ".repeat(s.depth)}${source.slice(s.from, s.to)} ${s.text}`);

Deno.test("each part gets its kind", () => {
  same(colors(String.raw`/^(?<id>\d+)[a-z\]]{2,}?|\.ab$/gi`), [
    "^=anchor", "(?<id>=group", String.raw`\d=class`, "+=quantifier", ")=group", "[=class", "a=text", "-=class",
    "z=text", String.raw`\]=escape`, "]=class", "{2,}?=quantifier", "|=alternation", String.raw`\.=escape`,
    "ab=text", "$=anchor", "gi=flag",
  ]);
});

Deno.test("explains step by step", () => {
  same(steps(String.raw`/^(\d+)-colou?r$/i`), [
    "^ start of the text",
    String.raw`(\d+) capture group 1: one or more digits`,
    "-colo the text “-colo”",
    "u? optionally “u”",
    "r “r”",
    "$ end of the text",
    "i flag i: ignore upper and lower case",
  ]);
});

Deno.test("groups, choices and lookarounds", () => {
  same(steps(String.raw`/(?:cat|dog\s)+(?!s)\1[^a-z0-9_]{2,4}/`), [
    String.raw`(?:cat|dog\s)+ group, one or more times:`,
    "  cat either the text “cat”",
    String.raw`  dog\s or:`,
    "    dog the text “dog”",
    String.raw`    \s a whitespace character`,
    "(?!s) only if not followed by: “s”",
    String.raw`\1 the same text as group 1`,
    "[^a-z0-9_]{2,4} 2 to 4 characters other than a to z, 0 to 9, “_”",
  ]);
});

Deno.test("odd input neither loops nor splits characters", () => {
  same(steps("/a{/"), ["a{ the text “a{”"]);
  same(steps("/😀+/u")[0], "😀+ one or more “😀” characters");
  for (const broken of ["/(/", "/)/", "/[/", "/\\/", "/", "//", "/(?<a/", "/[a-"]) steps(broken);
});
