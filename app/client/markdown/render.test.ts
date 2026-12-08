import { renderMarkdown, target } from "./render.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const ok = (condition: boolean, message = "failed") => {
  if (!condition) throw new Error(message);
};

Deno.test("raw HTML never becomes markup", () => {
  const html = renderMarkdown(
    '<img src=x onerror=alert(1)>\n\n<script>alert(2)</script>\n\ntext <a href="javascript:x">here</a> <!-- note -->\n\n[bad](javascript:alert(3))\n\n![i](x"onerror="y)',
  );
  ok(!/<script|<a |onerror="|<img src|note|alert\(2/.test(html), html);
  ok(html.includes("here"));
});

Deno.test("headings, task lists, front matter and images", () => {
  const html = renderMarkdown("---\na: 1\n---\n\n# Hi, there!\n\n## Hi there\n\n- [x] done\n\n![logo](a.png) see README.md");
  ok(html.includes('<code class="language-yaml">a: 1'), html);
  ok(html.includes('id="hi-there"') && html.includes('id="hi-there-1"'), html);
  ok(html.includes('<input type="checkbox" disabled checked> done'), html);
  ok(html.includes('<img data-src="a.png" alt="logo">'), html);
  ok(!html.includes("<a "), html);
});

Deno.test("where links point", () => {
  const at = (href: string) => target(href, "/p/docs/a.md", "/p");
  equal(at("#a%20b"), { anchor: "a b" });
  equal(at("https://example.com"), { web: "https://example.com" });
  equal(at("b%20c.md#part"), { file: "/p/docs/b c.md" });
  equal(at("../README.md"), { file: "/p/README.md" });
  equal(at("/assets/x.svg"), { file: "/p/assets/x.svg" });
  equal(at("mailto:a@example.com"), null);
});
