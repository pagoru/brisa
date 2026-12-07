import { byFormat, formatOf, growth, mainFormats, type History } from "./data";

const same = (actual: unknown, expected: unknown) => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} != ${b}`);
};

Deno.test("names a file's format", () => {
  same(["a/b.TS", "Makefile", ".gitignore", "a.d/x"].map(formatOf), ["ts", "none", "none", "none"]);
});

Deno.test("adds up files by format", () => {
  const files = [
    { path: "a.ts", size: 10, lines: 2 },
    { path: "b.ts", size: 20, lines: 5 },
    { path: "c.png", size: 99, lines: null },
  ];
  same(byFormat(files), [
    { format: "ts", files: 2, lines: 7, size: 30, largest: 5 },
    { format: "png", files: 1, lines: 0, size: 99, largest: 0 },
  ]);
});

Deno.test("follows the history, removals included", () => {
  const history: History = {
    paths: ["a.ts", "b.md"],
    folded: 0,
    commits: [
      { time: 0, author: "", subject: "", changes: [[0, "A", 10], [1, "A", 3]] },
      { time: 100, author: "", subject: "", changes: [[0, "M", -4], [1, "D", -3]] },
    ],
  };
  same(mainFormats(history, "lines"), ["ts", "md"]);
  same(growth(history, ["ts"], "lines"), [{ time: 0, values: [10, 3] }, { time: 100, values: [6, 0] }]);
  same(growth(history, ["ts"], "files"), [{ time: 0, values: [1, 1] }, { time: 100, values: [1, 0] }]);
});
