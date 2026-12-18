import { assertEquals } from "jsr:@std/assert";
import { isPage, pageAt, pageUrl } from "./pages";

const origin = "http://127.0.0.1:4100";

Deno.test("a page and its address, both ways", () => {
  for (const page of ["index.html", "docs/a b.html", "a#b?c/100%.html", "ñ.htm"]) {
    assertEquals([pageAt(origin, pageUrl(origin, page)), isPage(page)], [page, true]);
  }
  assertEquals(pageUrl(origin, "docs/a b.html"), `${origin}/docs/a%20b.html`);
  assertEquals(pageAt(origin, "http://localhost:4100/"), "index.html");
});

Deno.test("other addresses are no page of the project", () => {
  for (const url of ["http://127.0.0.1:3000/a.html", "http://example.com:4100/a.html", "nonsense", `${origin}/%zz`]) assertEquals(pageAt(origin, url), undefined);
  assertEquals(pageAt(undefined, `${origin}/a.html`), undefined);
  assertEquals(["a.html.ts", "a.xhtml", "html"].map(isPage), [false, false, false]);
});
