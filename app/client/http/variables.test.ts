import { parseHttp } from "./parse.ts";
import { build, curl, environment, environmentNames, fill, fromResponse, mergeEnvironments } from "./variables.ts";

const assertEquals = (found: unknown, expected: unknown, message = "") => {
  const [a, b] = [JSON.stringify(found), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${message || a} is not ${b}`);
};

const assertMatch = (found: string, pattern: RegExp) => {
  if (!pattern.test(found)) throw new Error(`${found} does not match ${pattern}`);
};

const assertThrows = (run: () => unknown, message: string) => {
  try {
    run();
  } catch (e) {
    if (String(e).includes(message)) return;
    throw e;
  }
  throw new Error("Nothing was thrown");
};

const one = (text: string) => parseHttp(text).requests[0];

Deno.test("private and nearer environment files win, and $shared is in every environment", () => {
  const all = mergeEnvironments([
    { path: "a", text: '{ "$shared": { "v": "1" }, "dev": { "host": "a", "port": 80 }, }' },
    { path: "b", text: '{ "dev": { "token": "secret", "host": "b" } }' },
  ]);
  assertEquals(environmentNames(all), ["dev"]);
  assertEquals(environment(all, "dev"), { v: "1", host: "b", port: "80", token: "secret" });
});

Deno.test("fills nested and generated variables, and reports unknown ones", () => {
  const values: Record<string, string> = { url: "{{host}}/api", host: "x" };
  const missing = new Set<string>();
  assertEquals(fill("{{url}}/{{ host }}/{{nope}}", (n) => values[n], missing), "x/api/x/{{nope}}");
  assertEquals([...missing], ["nope"]);
  assertMatch(fill("{{$uuid}} {{$randomInt 5 6}}", () => undefined, missing), /^[0-9a-f-]{36} 5$/);
});

Deno.test("builds a request, with a default scheme and encoded Basic auth", () => {
  const request = one("GET /me\nHost: {{h}}\nAuthorization: Basic ann pa ss");
  const built = build(request, () => "localhost:1", "/p");
  assertEquals(built.url, "http://localhost:1/me");
  assertEquals(built.headers[1], ["Authorization", `Basic ${btoa("ann:pa ss")}`]);
  assertThrows(() => build(request, () => undefined, "/p"), "No value for {{h}}");
});

Deno.test("sends body files, joins form lines and ends multipart lines with CRLF", () => {
  const multipart = one("POST x\nContent-Type: multipart/form-data; boundary=b\n\n--b\n\n< ./a.png\n--b--");
  assertEquals(build(multipart, () => "", "/p").body, [
    { text: "--b\r\n\r\n" },
    { file: "/p/./a.png" },
    { text: "\r\n--b--\r\n" },
  ]);
  const form = one("POST x\nContent-Type: application/x-www-form-urlencoded\n\na=1\n&b=2");
  assertEquals(build(form, () => "", "/p").body, [{ text: "a=1&b=2" }]);
  const template = one("POST x\n\n<@ t.json");
  assertEquals(build(template, () => "7", "/p", { "t.json": "[{{n}}]" }).body, [{ text: "[7]" }]);
});

Deno.test("takes values from an earlier response", () => {
  const previous = { headers: [["X-Id", "9"]] as [string, string][], body: '{"a":[{"b c":"d"}],"n":2}' };
  assertEquals(fromResponse(previous, "body", "$.a[0]['b c']"), "d");
  assertEquals(fromResponse(previous, "body", "$.n"), "2");
  assertEquals(fromResponse(previous, "body", "$.constructor"), undefined);
  assertEquals(fromResponse(previous, "headers", "x-id"), "9");
});

Deno.test("writes curl with quotes escaped", () => {
  const command = curl(build(one("POST http://a\nX: it's\n\nhi"), () => "", "/p"));
  assertEquals(command, "curl -L -X POST 'http://a' \\\n  -H 'X: it'\\''s' \\\n  --data-binary 'hi'");
});
