import { firstLine, plainText } from "./errorMessage.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("the line that says what went wrong, without colors", () => {
  const deno = "\x1b[0m\x1b[1m\x1b[31merror\x1b[0m: Uncaught ReferenceError: require is not defined\n    at Object (file:///x.js:7:42)\n";
  equal(firstLine(deno), "error: Uncaught ReferenceError: require is not defined");
  const node = `/lib/x.js:7\n${"a(b);".repeat(300)}\n   ^\n\nTypeError: x is not a function\n    at y (z.js:1:1)`;
  equal(firstLine(node), "TypeError: x is not a function");
  equal([firstLine("no such component"), firstLine("\n  one\ntwo"), firstLine(" \n")], ["no such component", "one", ""]);
  equal(plainText("\x1b[2ma\x1b[0m\r\nb\n"), "a\nb");
});
