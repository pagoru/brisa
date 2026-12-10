import { unusedRanges } from "./unusedDim.ts";

Deno.test("only unused codes are dimmed, clamped to the document", () => {
  const found = [
    { from: 10, to: 14, code: 6133 },
    { from: 0, to: 5, code: 2322 },
    { from: 20, to: 40, code: 6192 },
    { from: 3, to: 3, code: 6133 },
  ];
  const got = JSON.stringify(unusedRanges(found, 30));
  if (got !== JSON.stringify([{ from: 10, to: 14 }, { from: 20, to: 30 }])) throw new Error(got);
});
