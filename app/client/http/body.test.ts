import { kindOf, prettyJson } from "./body.ts";

const assertEquals = (found: unknown, expected: unknown, message = "") => {
  const [a, b] = [JSON.stringify(found), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${message || a} is not ${b}`);
};

const bytes = (text: string) => new TextEncoder().encode(text);

Deno.test("picks a view by content type, or by what arrived", () => {
  assertEquals(kindOf("image/svg+xml", bytes("<svg/>")).type, "image");
  assertEquals(kindOf("application/problem+json; charset=utf-8", bytes("{}")).type, "json");
  assertEquals(kindOf("text/html", bytes("<p>")), { type: "text", name: "response.html" });
  assertEquals(kindOf("", bytes(" [1]")).type, "json");
  assertEquals(kindOf("application/octet-stream", new Uint8Array([1, 0, 2])).type, "binary");
});

Deno.test("indents JSON and keeps long numbers as written", () => {
  assertEquals(
    prettyJson('{"id":12345678901234567890,"a":[],"b":["x,{",1.50]}'),
    '{\n  "id": 12345678901234567890,\n  "a": [],\n  "b": [\n    "x,{",\n    1.50\n  ]\n}',
  );
  assertEquals(prettyJson("{broken"), "{broken");
});
