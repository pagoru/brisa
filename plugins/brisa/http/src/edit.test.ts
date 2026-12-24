import { deepStrictEqual as equal } from "node:assert";
import { append, bodyOf, duplicate, params, places, remove, setBody, setHeader, setNamedHeader, setTarget, setTitle, withParams } from "./edit.ts";
import { parseHttp } from "../../../../app/client/http/parse.ts";

const TEXT = `@api = http://localhost/v1

### List
# A note.
GET {{api}}/items
    ?page=1
    &size=2
Accept: application/json
# X-Debug: 1
// Only a note: here
Authorization: Bearer {{token}}

### Create
# @name created
POST {{api}}/items HTTP/1.1
Content-Type: application/json

{
  "name": "a: b"
}

> {% client.log(1) %}

### Drop
DELETE {{api}}/items/1
`;
const at = (text: string, index: number) => parseHttp(text).requests[index];
/** The lines that differ, when none were added or removed. */
const changed = (after: string, before = TEXT) => {
  const [a, b] = [after.split("\n"), before.split("\n")];
  equal(a.length, b.length);
  return a.filter((line, i) => line !== b[i]);
};

Deno.test("an address changes only its own lines, and stays over several", () => {
  equal(changed(setTarget(TEXT, at(TEXT, 0), "GET", "{{api}}/items?page=2&size=2")), ["    ?page=2"]);
  equal(changed(setTarget(TEXT, at(TEXT, 2), "PATCH", "{{api}}/items/1")), ["PATCH {{api}}/items/1"]);
  equal(at(setTarget(TEXT, at(TEXT, 0), "GET", "{{api}}/items"), 0).headers.length, 2);
});

Deno.test("headers are found, commented ones too, and notes are left alone", () => {
  const list = at(TEXT, 0);
  equal(places(TEXT, list).headers.map(({ name, value, on }) => [name, value, on]).slice(0, 2), [["Accept", "application/json", true], ["X-Debug", "1", false]]);
  equal(changed(setHeader(TEXT, list, 1, { name: "X-Debug", value: "1", on: true })), ["X-Debug: 1"]);
  equal(changed(setHeader(TEXT, list, 0, { name: "Accept", value: "*/*", on: false })), ["# Accept: */*"]);
  equal(setHeader(TEXT, list, 0), TEXT.replace("Accept: application/json\n", ""));
});

Deno.test("a header is added after the last one, or under the address", () => {
  equal(setHeader(TEXT, at(TEXT, 1), 1, { name: "X-Id", value: "7", on: true }), TEXT.replace("Content-Type: application/json\n", "$&X-Id: 7\n"));
  equal(setNamedHeader(TEXT, at(TEXT, 2), "Authorization", "Basic a b"), TEXT.replace("DELETE {{api}}/items/1\n", "$&Authorization: Basic a b\n"));
  equal(setNamedHeader(TEXT, at(TEXT, 2), "Authorization"), TEXT);
  equal(setNamedHeader(TEXT, at(TEXT, 0), "authorization"), TEXT.replace("Authorization: Bearer {{token}}\n", ""));
});

Deno.test("a body keeps the response script after it", () => {
  const create = at(TEXT, 1);
  equal(bodyOf(TEXT, create), '{\n  "name": "a: b"\n}');
  equal(setBody(TEXT, create, "x"), TEXT.replace('{\n  "name": "a: b"\n}', "x"));
  equal(setBody(TEXT, create, bodyOf(TEXT, create)), TEXT);
  const none = setBody(TEXT, create, "");
  equal([bodyOf(none, at(none, 1)), none.includes("client.log(1)")], ["", true]);
});

Deno.test("a body is added where there was none, also at the end of the file", () => {
  for (const text of [TEXT, TEXT.trimEnd()]) {
    const next = setBody(text, at(text, 2), "{}");
    equal([bodyOf(next, at(next, 2)), at(next, 2).url], ["{}", "{{api}}/items/1"]);
  }
});

Deno.test("parameters come back as they were written", () => {
  equal(params("/a"), []);
  equal(params("/a?q=one%20two&e=&f&u={{b?x&y}}").slice(0, 3), [{ name: "q", value: "one two", on: true }, { name: "e", value: "", on: true }, { name: "f", value: "", on: true }]);
  equal(withParams("/a?old=1", [{ name: "q", value: "a&b = {{c d}}", on: true }]), "/a?q=a%26b%20%3D%20{{c d}}");
  equal(withParams("/a?old=1", []), "/a");
});

Deno.test("requests are renamed, copied, removed and added", () => {
  equal(changed(setTitle(TEXT, at(TEXT, 1), "Make")), ["### Make"]);
  equal(setTitle("GET /a\n", at("GET /a\n", 0), "One"), "### One\nGET /a\n");
  const twice = parseHttp(duplicate(TEXT, at(TEXT, 1))).requests;
  equal(twice.map((r) => [r.title, r.name]), [["List", ""], ["Create", "created"], ["Create copy", ""], ["Drop", ""]]);
  equal(parseHttp(duplicate(TEXT, at(TEXT, 2))).requests.map((r) => r.title), ["List", "Create", "Drop", "Drop copy"]);
  equal(parseHttp(remove(TEXT, at(TEXT, 1))).requests.map((r) => r.title), ["List", "Drop"]);
  equal(append("", "New"), "### New\nGET {{host}}/\n");
  equal(append(TEXT, "New").startsWith(TEXT), true);
});
