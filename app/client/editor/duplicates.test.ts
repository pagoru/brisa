import { Duplicates } from "../../core/types/duplicates.ts";

const assertEquals = (found: unknown, expected: unknown) => {
  if (JSON.stringify(found) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(found)} != ${JSON.stringify(expected)}`);
};

const total = (name: string, list: string, item: string, rate = "0.21", call = "round") => `export function ${name}(${list}: { price: number; count: number }[]) {
  let sum = 0;
  for (const ${item} of ${list}) {
    // the price of each
    sum += ${item}.price * ${item}.count;
  }
  const tax = sum * ${rate};
  return { sum, tax, total: Math.${call}(sum + tax) };
}
`;

const search = (files: Record<string, string>, path = "/p/a.ts") =>
  new Duplicates().find(path, new Map(Object.keys(files).map((f) => [f, "1"])), (f) => files[f], (f) => f.slice(3));

Deno.test("a copy with other variable names is found", () => {
  const [found, ...rest] = search({ "/p/a.ts": total("cart", "items", "item"), "/p/b.ts": `const x = 1;\n${total("order", "lines", "line")}` });
  assertEquals(rest, []);
  assertEquals(found.message, "Duplicated code (9 lines), also in b.ts:2.");
  assertEquals([found.from, found.also], [0, [{ path: "/p/b.ts", line: 2, column: 0 }]]);
});

Deno.test("two copies in one file point at each other", () => {
  const text = `${total("cart", "items", "item")}\n${total("order", "lines", "line")}`;
  assertEquals(search({ "/p/a.ts": text }).map((d) => d.also[0].line), [11, 1]);
});

Deno.test("other values, members or short code are no duplicate", () => {
  const original = total("cart", "items", "item");
  assertEquals(search({ "/p/a.ts": original, "/p/b.ts": total("order", "lines", "line", "0.1", "floor") }), []);
  const short = "export function add(a: number, b: number) {\n  return a + b;\n}\n";
  assertEquals(search({ "/p/a.ts": short, "/p/b.ts": short }), []);
});

Deno.test("imports are not compared", () => {
  const imports = Array.from({ length: 12 }, (_, i) => `import { a${i}, b${i} } from "./m${i}.ts";`).join("\n");
  assertEquals(search({ "/p/a.ts": imports, "/p/b.ts": imports }), []);
});
