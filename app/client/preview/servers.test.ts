import { findServers, linksIn, toUrl, watchOutput, servers } from "./servers.ts";

const same = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("finds local addresses in colored output", () => {
  same(findServers("  ➜  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m\n"), ["http://localhost:5173/"]);
  same(findServers("Listening on http://0.0.0.0:8000. See https://deno.land/x"), ["http://localhost:8000"]);
});

Deno.test("waits for the whole line", () => {
  Object.assign(globalThis, { window: globalThis });
  const read = watchOutput("/p");
  const bytes = (text: string) => new TextEncoder().encode(text);
  read(bytes("on http://localhost:30"));
  same(servers("/p"), []);
  read(bytes("00/\r\n"));
  same(servers("/p"), ["http://localhost:3000/"]);
});

Deno.test("reads the address bar", () => {
  same(toUrl("3000"), "http://localhost:3000/");
  same(toUrl("localhost:5173/a"), "http://localhost:5173/a");
  same(toUrl("https://example.com"), "https://example.com/");
  same(toUrl("file:///etc/passwd"), "");
  same(toUrl("javascript://x"), "");
});

Deno.test("places links in a line", () => {
  same(linksIn("see http://0.0.0.0:80/a."), [{ start: 4, text: "http://0.0.0.0:80/a", url: "http://localhost:80/a" }]);
});
