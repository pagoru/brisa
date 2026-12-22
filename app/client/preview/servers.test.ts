import { adoptServers, findServers, followRestarts, linksIn, moveTo, portOf, sameServer, SETTLE, toUrl, watchOutput, servers, setPorts } from "./servers.ts";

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

Deno.test("follows a restarted process", async () => {
  Object.assign(globalThis, { window: globalThis });
  const bytes = (text: string) => new TextEncoder().encode(text);
  const calls: string[] = [];
  let page = "http://localhost:4000/a";
  const read = watchOutput("/r", "t1");
  read(bytes("http://localhost:4000/\n"));
  const stop = followRestarts("/r", () => page, {
    reload: () => calls.push("reload"),
    move: (url) => {
      calls.push(`move ${url}`);
      page = moveTo(page, url);
    },
  });
  read(bytes("http://localhost:4000/\n"));
  same(calls, ["reload"]);
  // Another port, and the old one is not printed again: the process moved.
  read(bytes("http://localhost:4001/\n"));
  await new Promise((r) => setTimeout(r, SETTLE + 100));
  same(calls, ["reload", "move http://localhost:4001/"]);
  same(page, "http://localhost:4001/a");
  // A start that prints two ports, one of them the page's: no move.
  read(bytes("http://localhost:4002/\nhttp://localhost:4001/\n"));
  await new Promise((r) => setTimeout(r, SETTLE + 100));
  same(calls.length, 3);
  stop();
});

Deno.test("offers a port nothing printed, then drops it when it closes", () => {
  Object.assign(globalThis, { window: globalThis });
  setPorts("/ports", "t", [5173]);
  same(servers("/ports"), ["http://localhost:5173"]);
  setPorts("/ports", "t", [5173, 3000]);
  same(servers("/ports"), ["http://localhost:5173", "http://localhost:3000"]);
  setPorts("/ports", "t", []);
  same(servers("/ports"), []);
});

Deno.test("the same server is told by scheme and port", () => {
  same(sameServer("http://localhost:2026", "http://localhost:2026/"), true);
  same(sameServer("http://localhost:2026", "http://127.0.0.1:2026/app"), true);
  same(sameServer("http://localhost:2026", "http://localhost:2027/"), false);
  same(sameServer("http://localhost:2026", undefined), false);
});

Deno.test("takes over the servers of another window", () => {
  Object.assign(globalThis, { window: globalThis });
  const root = "/adopt";
  const calls: string[] = [];
  const off = followRestarts(root, () => "http://localhost:5173/cart", { reload: () => calls.push("reload"), move: (url) => calls.push(url) });
  const vite = { url: "http://localhost:5173/", source: "t", at: 1 };
  adoptServers(root, [vite]);
  same(servers(root), [vite.url]);
  // Known already: nothing has started.
  same(calls, []);
  adoptServers(root, [{ url: "http://localhost:3000/", source: "other", at: 2 }, vite]);
  same(calls, []);
  // Printed again by its terminal: it was restarted.
  adoptServers(root, [{ ...vite, at: 3 }]);
  same(calls, ["reload"]);
  adoptServers(root, []);
  same(servers(root), []);
  off();
});

Deno.test("reads the port of an address", () => {
  same(["http://localhost:3000/a", "http://localhost/", "https://127.0.0.1"].map(portOf), [3000, 80, 443]);
});
