import { findValue, findValues, isEnvFile } from "./envValues";

const same = (a: unknown, b: unknown) => {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  if (x !== y) throw new Error(`${x} != ${y}`);
};

Deno.test("env file names", () => {
  same([".env", ".env.local", "a/.env.production", "env.ts", "x.env"].map(isEnvFile), [true, true, true, false, false]);
});

Deno.test("finds values, not keys or comments", () => {
  const text = `# KEY=no\nA=1\nexport B = "x # y" # note\nC=\nD=plain # c\n`;
  const names = findValues(text).map((v) => [v.name, text.slice(v.from, v.to)]);
  same(names, [["A", "1"], ["B", '"x # y"'], ["D", "plain"]]);
  same(findValue("EMPTY="), undefined);
});
