import { parseHttp, requestAt } from "./parse.ts";

const assertEquals = (found: unknown, expected: unknown, message = "") => {
  const [a, b] = [JSON.stringify(found), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${message || a} is not ${b}`);
};

const file = parseHttp(`@host = localhost:8000
### List
# @name list
GET {{host}}/items
    ?page=1
    &size=2 HTTP/1.1
Accept: application/json
# X-Off: 1

###
// @no-redirect
// @no-log
< {% request.variables.set("a", 1) %}
POST http://localhost/items
Content-Type: application/json

{
  "# not a comment": true
}

> {%
client.global.set("id", 1)
%}
>> saved.json
###
https://example.com
###
`);

Deno.test("reads requests, directives and file variables", () => {
  assertEquals(file.variables, { host: "localhost:8000" });
  assertEquals(file.requests.length, 3);
  const [list, create, bare] = file.requests;
  assertEquals([list.name, list.title, list.method, list.url], ["list", "List", "GET", "{{host}}/items?page=1&size=2"]);
  assertEquals(list.headers, [["Accept", "application/json"]]);
  assertEquals(list.body, []);
  assertEquals([create.method, create.noRedirect, create.noLog], ["POST", true, true]);
  assertEquals(create.body, ["{", '  "# not a comment": true', "}"]);
  assertEquals([bare.method, bare.url], ["GET", "https://example.com"]);
});

Deno.test("finds the request of a line", () => {
  assertEquals(file.requests.map((r) => r.line), [4, 14, 26]);
  assertEquals(requestAt(file, 7)?.name, "list");
  assertEquals(requestAt(file, 18)?.method, "POST");
  assertEquals(requestAt(file, 1), undefined);
});
