import { assert, assertEquals, assertMatch, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { fromFileUrl, join } from "jsr:@std/path@1";
import { decode, encode } from "./keys.ts";
import { countOf, factsOf } from "./file.ts";
import { type Key, keyOf, kindOf, textOf, valueOf } from "./value.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const general = { daily: false, keep: 10, step: true };
const APP = `/** The database. */
export const kv = await Deno.openKv(Deno.env.get("SHOP_KV") ?? "./data/shop.db");
`;
const DB = "data/shop.db";

/** The service on a project, as Brisa runs it (src/krv.rs). */
async function start(files: Record<string, string> = { "deno.json": "{}", "src/kv.ts": APP }, net = false) {
  const root = await Deno.realPath(await Deno.makeTempDir({ prefix: "kv" })), state = await Deno.realPath(await Deno.makeTempDir({ prefix: "kv-state" }));
  const at = (path: string) => join(root, path), here = fromFileUrl(new URL("..", import.meta.url)), own = join(state, "location_data", "0".repeat(64), "kv.sqlite3");
  for (const [path, text] of Object.entries(files)) { await Deno.mkdir(join(at(path), ".."), { recursive: true }); await Deno.writeTextFile(at(path), text); }
  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", "--no-prompt", "--no-lock", "--unstable-kv", "--config", join(here, "kv", "deno.jsonc"), `--allow-read=${root},${state},${here}`, `--allow-write=${root},${state}`, "--allow-env", ...(net ? ["--allow-net"] : []), join(here, "kv", "main.ts"), root, state, JSON.stringify({ [at("deno.json")]: own })],
    cwd: root, stdin: "piped", stdout: "piped", stderr: "inherit",
  }).spawn();
  const input = child.stdin.getWriter(), waiting = new Map<number, (line: Any) => void>();
  const reading = (async () => {
    let rest = "";
    for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      for (const line of lines) { const it = JSON.parse(line); waiting.get(it.id)!(it); }
    }
  })();
  let id = 0;
  const ask = async (method: string, key = "", args: Any = {}): Promise<Any> => {
    const mine = ++id, answer = new Promise<Any>((done) => waiting.set(mine, done));
    await input.write(new TextEncoder().encode(`${JSON.stringify({ id: mine, method, key, args: { general, ...args } })}\n`));
    const { value, error } = await answer;
    if (error) throw Object.assign(new Error(error.message ?? error.kind), error);
    return value;
  };
  const list = async (prefix = "", more = {}, key = DB) => await ask("list", key, { page: { prefix, filter: "", reverse: false, offset: 0, ...more } });
  /** What the app does meanwhile. */
  const app = async <T>(work: (kv: Deno.Kv) => Promise<T>, path = DB) => { using kv = await Deno.openKv(at(path)); return await work(kv); };
  return {
    root, state, own, ask, at, list, app, read: (path: string) => Deno.readTextFileSync(at(path)),
    keys: async (prefix = "", more = {}, key = DB) => (await list(prefix, more, key)).entries.map((e: Any) => e.key) as string[],
    save: async (key: string, value: string, more = {}) => await ask("save", DB, { entry: { key, value, version: null, ...more } }),
    [Symbol.asyncDispose]: async () => { await input.close(); await child.status; await reading; await Deno.remove(root, { recursive: true }); await Deno.remove(state, { recursive: true }); },
  };
}
async function shop() {
  const s = await start();
  await s.ask("choose", "", { choice: { create: DB } });
  await s.app(async (kv) => {
    for (const [id, name] of [["id1", "ana"], ["id2", "bo"], ["id3", "chloe"], ["id4", "dev"]]) {
      await kv.set(["users", id], { id, name, email: `${name}@mail.example`, points: 10 });
      await kv.set(["users_by_email", `${name}@mail.example`], id);
      await kv.set(["orders", id, "o1"], { total: 12.5, at: new Date(0) });
    }
    await kv.set(["visits"], new Deno.KvU64(7n));
  });
  await s.ask("refresh", DB);
  return s;
}

Deno.test("values come back as they were, and only values are read", () => {
  const value = { a: "it's \"x\"\n\u2028😀", b: -1.5, c: 10n, d: new Date(0), e: new Uint8Array([1, 2]), f: new Set(["x"]), g: new Map<unknown, unknown>([["k", { n: null }]]), h: new Deno.KvU64(7n), "i-j": [true, undefined, -0, NaN, -Infinity, 1e21, -3n], k: {}, l: [], __proto_: 1 };
  assertEquals(valueOf(textOf(value)), value);
  assertEquals(valueOf(textOf(value, 20)), value);
  assertEquals(valueOf("{ a: 1, // note\n /* b */ 'b': 'x\\u0041\\'', 3: 0x1F, c: 0xffn, d: 1_000, e: `t`, }"), { a: 1, b: "xA'", 3: 31, c: 255n, d: 1000, e: "t" });
  assertEquals(kindOf(valueOf(textOf(new Date(NaN)))), "date");
  for (const [text, why] of [["{ a: paid }", /Line 1: paid is a name/], ["{\n a: }", /Line 2/], ["fetch('x')", /not a value/], ["new Foo()", /new Foo/], ["`${x}`", /worked out/], ["'a", /does not end/], ["1 2", /belong/], ["", /no value/], ["[1", /missing at the end/], ["new Date('x')", /not a date/], ["-[1]", /belong/]] as const) assertThrows(() => valueOf(text), Error, undefined, text) as Error && assertMatch(String((() => { try { valueOf(text); } catch (e) { return e; } })()), why);
  const round: Any = {};
  round.me = round;
  assertThrows(() => valueOf(textOf(round)));
  assertThrows(() => keyOf("[]"));
  assertThrows(() => keyOf('["a", {}]'));
});

Deno.test("keys are read as Deno KV writes them", async () => {
  const path = await Deno.makeTempFile(), keys: Key[] = [["a", "b\0c", ""], [1, -2.5, 0, -1e300], [3n, -300n, 0n, 2n ** 80n, -(2n ** 80n), 255n, 256n, -(2n ** 64n) + 1n], [true, false], [new Uint8Array([0, 255, 0]), "x"], ["é😀"]];
  {
    using kv = await Deno.openKv(path);
    for (const [i, key] of keys.entries()) await kv.set(key, i, i ? { expireIn: 1e8 } : {});
  }
  const facts = factsOf(path, keys);
  assertEquals(facts.map((f) => f.size > 0), keys.map(() => true));
  assertEquals(facts.map((f) => f.expires !== null), keys.map((_, i) => i > 0));
  for (const key of keys) assertEquals(decode(encode(key)), key);
  assertEquals(countOf(path, []), keys.length);
  await Deno.remove(path);
});

Deno.test("finds what the project opens", async () => {
  await using s = await start();
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.name]), [["none", DB]]);
  await s.ask("choose", "", { choice: { create: DB } });
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.main, d.ready]), [[DB, true, false]]);
  assertMatch(s.read("data/.gitignore"), /shop\.db\*/);
  await s.ask("ready", DB, { options: { name: "Shop" } });
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.name, d.ready]), [["Shop", true]]);
  const info = await s.ask("info", DB);
  assertEquals([info.app, info.start], ["src/kv.ts", 'import { kv } from "../kv.ts";\n\n']);
  // Another one for the app, and a new place for it.
  await s.ask("choose", "", { choice: { create: "kv/two.db" } });
  await s.ask("default", "kv/two.db");
  assertEquals(s.read("src/kv.ts"), APP.replace("./data/shop.db", "./kv/two.db"));
  assertEquals(await s.ask("move", "kv/two.db", { path: "kv/three" }), "kv/three");
  assertMatch(s.read("src/kv.ts"), /"\.\/kv\/three"/);
  await assertRejects(() => s.ask("remove_file", "kv/three"), Error, "The app uses it");
  await s.ask("remove_file", DB);
  assertEquals((await s.ask("databases")).all.map((d: Any) => d.id), ["kv/three"]);
});

Deno.test("the one that Deno keeps, and code in other shapes", async () => {
  await using s = await start({ "deno.json": "{}", "main.ts": "const db = await Deno.openKv();\nDeno.serve(() => new Response(String(db)));\n" });
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.name]), [["none", "Deno's own"]]);
  assertEquals((await s.ask("choose", "", { choice: { own: true } })).id, s.own);
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.name, d.detail, d.main]), [["Deno's own", "Deno.openKv()", true]]);
  assertEquals((await s.ask("info", s.own)).start, "const kv = await Deno.openKv();\n\n");
  await s.ask("choose", "", { choice: { create: "kv/a.db" } });
  await s.ask("default", "kv/a.db");
  assertMatch(s.read("main.ts"), /Deno\.openKv\("\.\/kv\/a\.db"\)/);
  await s.ask("default", s.own);
  assertMatch(s.read("main.ts"), /Deno\.openKv\(\)/);
  await Deno.writeTextFile(s.at("main.ts"), 'const at = () => ["kv", "a.db"].join("/");\nconst db = await Deno.openKv(at());\nexport { db as store };\n');
  assertEquals((await s.ask("databases")).all.find((d: Any) => d.main)?.id, "kv/a.db");
  assertEquals((await s.ask("info", "kv/a.db")).start, 'import { store as kv } from "../main.ts";\n\n');
});

Deno.test("a project without code gets it when the app has to use a database", async () => {
  await using s = await start({ "deno.json": "{}" });
  await s.ask("ready", "none", { create: "kv/local.db", options: {} });
  assertEquals((await s.ask("info", "kv/local.db")).start, 'const kv = await Deno.openKv("./kv/local.db");\n\n');
  await s.ask("default", "kv/local.db");
  assertMatch(s.read("kv/mod.ts"), /export const kv = await Deno\.openKv\(Deno\.env\.get\("KV_PATH"\) \?\? "\.\/kv\/local\.db"\)/);
  assertEquals(JSON.parse(s.read("deno.json")), { unstable: ["kv"] });
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.main]), [["kv/local.db", true]]);
});

Deno.test("shows entries by the parts of their keys, and changes nothing", async () => {
  await using s = await shop();
  const before = await s.ask("version", DB), { nodes } = await s.ask("tree", DB, { prefix: "[]" });
  assertEquals(nodes.map((n: Any) => [n.name, n.count, n.entry, n.deeper]), [["orders", 4, false, true], ["users", 4, false, false], ["users_by_email", 4, false, false], ["visits", 1, true, false]]);
  assertEquals((await s.ask("tree", DB, { prefix: '["orders"]' })).nodes.map((n: Any) => n.prefix), ["id1", "id2", "id3", "id4"].map((u) => `["orders", "${u}"]`));
  const users = await s.list('["users"]');
  assertEquals(users.indexes, { email: "users_by_email" });
  assertEquals(users.entries[0].fields.name, { text: '"ana"', kind: "string" });
  assertEquals(await s.keys('["users"]', { filter: "value.name.length > 3", reverse: true }), ['["users", "id3"]']);
  assertEquals(await s.keys("", { offset: 11 }), ['["users_by_email", "dev@mail.example"]', '["visits"]']);
  await assertRejects(() => s.list("", { filter: "value." }), Error, "filter:");
  assertEquals((await s.ask("get", DB, { entry: '["visits"]' })).value, "new Deno.KvU64(7n)");
  const { found } = await s.ask("related", DB, { entry: '["users", "id1"]' });
  assertEquals(found.map((r: Any) => [r.key, r.index, r.where]), [['["users_by_email", "ana@mail.example"]', true, "finds it"], ['["orders", "id1", "o1"]', false, "in its key"]]);
  assertEquals((await s.ask("test", DB)).map((c: Any) => c.state), ["good", "good", "good", "good", "good", "good"]);
  assertEquals(await s.ask("version", DB), before);
});

Deno.test("saves an entry with the ones that find it, and keeps its time", async () => {
  await using s = await shop();
  const user = async () => await s.ask("get", DB, { entry: '["users", "id1"]' });
  await s.app((kv) => kv.set(["users", "id1"], { id: "id1", name: "ana", email: "ana@mail.example", points: 10 }, { expireIn: 1e8 }));
  const { version, expires } = await user();
  await s.ask("cells", DB, { changes: [{ key: '["users", "id1"]', version, cells: { email: "a@mail.example", points: "12" } }] });
  assertEquals(await s.keys('["users_by_email"]'), ["a@", "bo@", "chloe@", "dev@"].map((n) => `["users_by_email", "${n}mail.example"]`));
  const now = await user();
  assert(Math.abs(now.expires - expires) < 5000);
  assertEquals((await s.app((kv) => kv.get<Any>(["users", "id1"]))).value.points, 12);
  await assertRejects(() => s.ask("cells", DB, { changes: [{ key: '["users", "id1"]', version, cells: { points: "1" } }] }), Error, "Something else changed");
  await assertRejects(() => s.ask("cells", DB, { changes: [{ key: '["users", "id1"]', version: now.version, cells: { points: "many" } }] }), Error, "was a number");
  await assertRejects(() => s.ask("cells", DB, { changes: [{ key: '["users", "id1"]', version: now.version, cells: { email: "bo@mail.example" } }] }), Error, "taken by another");
  await assertRejects(() => s.save('["users", "id2"]', "1"), Error, "already there");
  // A new name takes along what leads to it.
  await s.ask("save", DB, { entry: { old: '["users", "id1"]', key: '["users", "id9"]', value: now.value, version: now.version, expires: null } });
  assertEquals((await s.app((kv) => kv.get(["users_by_email", "a@mail.example"]))).value, "id9");
  assertEquals((await s.ask("get", DB, { entry: '["users", "id9"]' })).expires, null);
  assertEquals(await user(), null);
  await assertRejects(() => s.save('["big"]', JSON.stringify("x".repeat(70_000))), Error, "64 KiB");
});

Deno.test("copies of a whole entry are kept in step too", async () => {
  await using s = await start();
  await s.ask("choose", "", { choice: { create: DB } });
  await s.app(async (kv) => { for (const id of ["a", "b", "c"]) for (const key of [["people", id], ["people_by_mail", `${id}@x`]]) await kv.set(key, { id, mail: `${id}@x`, age: 1 }); });
  const { entries: [{ version }] } = await s.list('["people"]');
  await s.ask("cells", DB, { changes: [{ key: '["people", "a"]', version, cells: { mail: "z@x", age: "2" } }] });
  assertEquals((await s.app((kv) => kv.get(["people_by_mail", "z@x"]))).value, { id: "a", mail: "z@x", age: 2 });
  assertEquals((await s.app((kv) => kv.get(["people_by_mail", "a@x"]))).value, null);
});

Deno.test("clears, backs up, restores and copies", async () => {
  await using s = await shop();
  await assertRejects(async () => { await s.ask("set", DB, { options: { readOnly: true } }); await s.ask("clear", DB, { prefix: "[]" }); }, Error, "read only");
  await s.ask("set", DB, { options: { readOnly: false } });
  assertEquals(await s.ask("clear", DB, { prefix: '["orders"]' }), 4);
  assertEquals(await s.ask("clear", DB, { prefix: "[]" }), 9);
  assertEquals(await s.keys(), []);
  const all = await s.ask("backups", DB);
  assertEquals(all.map((b: Any) => [b.why, b.rows, b.since]), [["Before it was cleared", 9, 9], ['Before ["orders"] was cleared', 13, 13]]);
  const copy = await s.ask("copy", DB, { backup: all[1].name });
  assertEquals((await s.keys("", {}, copy)).length, 13);
  await s.ask("delete", copy, { keys: ['["visits"]'] });
  await s.ask("return", DB, { name: all[1].name });
  assertEquals((await s.keys()).length, 13);
  await s.ask("forget", copy);
  assertEquals((await s.ask("databases")).all.length, 1);
});

Deno.test("adds entries like the ones there are, and tells what is wrong", async () => {
  await using s = await shop();
  assertEquals(await s.ask("draft", DB, { prefix: '["users"]' }), { key: '["users", ""]', value: '{ id: "", name: "", email: "", points: 0 }', like: '["users", "id4"]' });
  assertEquals(await s.ask("fill", DB, { prefix: '["users"]', count: 5 }), 5);
  assertEquals((await s.keys('["users_by_email"]')).length, 9);
  await s.app(async (kv) => { await kv.set(["users_by_email", "old@mail.example"], "gone"); await kv.set(["orders", 7, "o1"], { total: "3", at: new Date() }); await kv.set(["report"], "x".repeat(60_000)); });
  const bad = (await s.ask("test", DB)).filter((c: Any) => c.state === "bad").map((c: Any) => c.name);
  assertEquals(bad, ["Keys of the same kind", "Values alike", "Entries that find others", "Size"]);
});

Deno.test("runs calls on the database that shows, and asks before one writes", async () => {
  await using s = await shop();
  const run = (text: string, write = false, key = DB) => s.ask("run", key, { name: "Call", text, write });
  const first = 'import { kv } from "../kv.ts";\n';
  const list = await run(`${first}console.log("hi", 1n);\nkv.list({ prefix: ["users"] });`);
  assertEquals([list.rows.length, list.rows[0].key, list.rows[0].name, list.log, list.used], [4, '["users", "id1"]', "ana", ["hi 1n"], { users: "read" }]);
  assertEquals((await run(`${first}await kv.get(["nope"]);`)).empty, "There is no such entry.");
  await assertRejects(() => run(`${first}await kv.set(["a"], 1);`), Error, "writes");
  await assertRejects(() => run(`${first}await kv.atomic().sum(["visits"], 1n).commit();`), Error, "writes");
  assertEquals((await run(`${first}await kv.atomic().sum(["visits"], 1n).commit();`, true)).used, { visits: "changed" });
  assertEquals((await s.ask("get", DB, { entry: '["visits"]' })).value, "new Deno.KvU64(8n)");
  const copy = await s.ask("copy", DB);
  await run('const kv = await Deno.openKv("./data/shop.db");\nawait kv.delete(["visits"]);', true, copy);
  assert(await s.ask("get", DB, { entry: '["visits"]' }));
  assertEquals(await s.ask("get", copy, { entry: '["visits"]' }), null);
  const endless = run("while (true);");
  await new Promise((r) => setTimeout(r, 500));
  await s.ask("stop", DB);
  await assertRejects(() => endless, Error, "stopped");
  await assertRejects(() => run('await fetch("https://example.com");'));
});

Deno.test({ name: "keeps its lock on a database while it looks for others", ignore: Deno.build.os !== "linux", fn: async () => {
  await using s = await shop();
  const { ino } = Deno.statSync(s.at(DB)), locks = () => Deno.readTextFileSync("/proc/locks").split("\n").filter((l) => l.includes(`:${ino} `)).length;
  await s.list();
  assertEquals(locks() > 0, true);
  await s.ask("databases");
  assertEquals(locks() > 0, true);
} });

Deno.test("a new database gets a path that nothing has", async () => {
  await using s = await start();
  const free = async () => (await s.ask("setup", "none", { file: "kv/local.db" })).free;
  assertEquals(await free(), DB);
  for (const next of ["kv/local.db", "kv/local-2.db", "kv/local-3.db"]) {
    await s.ask("ready", "none", { options: {}, create: await free() });
    assertEquals(await free(), next);
  }
});

// It needs `denokv`, the server that Deno has for this: DENOKV=/path/to/denokv.
const server = Deno.env.get("DENOKV");
Deno.test({ name: "a remote database", ignore: !server, fn: async () => {
  const token = "a-token-of-the-test", port = "4519", file = await Deno.makeTempFile();
  const child = new Deno.Command(server!, { args: ["--sqlite-path", file, "serve", "--addr", `127.0.0.1:${port}`, "--access-token", token], stdout: "null", stderr: "null" }).spawn();
  try {
    for (let i = 0; i < 50; i++) try { (await Deno.connect({ port: Number(port) })).close(); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    await using s = await start(undefined, true);
    await assertRejects(() => s.ask("choose", "", { choice: { url: "http://example.com" } }), Error, "https://");
    const { id } = await s.ask("choose", "", { choice: { url: `http://localhost:${port}`, token } });
    await assertRejects(() => s.ask("save", id, { entry: { key: '["a", 1]', value: "1", version: null } }), Error, "read only");
    await s.ask("set", id, { options: { readOnly: false } });
    for (const n of [1, 2, 3]) await s.ask("save", id, { entry: { key: `["a", ${n}, "x"]`, value: `{ n: ${n}, at: new Date(0) }`, version: null } });
    assertEquals(await s.keys('["a"]', {}, id), ['["a", 1, "x"]', '["a", 2, "x"]', '["a", 3, "x"]']);
    assertEquals((await s.ask("tree", id, { prefix: "[]" })).nodes, [{ prefix: '["a"]', name: "a", count: 3, entry: false, deeper: true }]);
    assertEquals((await s.ask("run", id, { name: "Call", text: 'import { kv } from "../kv.ts";\nkv.list({ prefix: ["a"] });', write: false })).rows.length, 3);
    assertEquals([await s.ask("version", id), await s.ask("backups", id)], [null, []]);
    const copy = await s.ask("copy", id);
    assertEquals(await s.ask("clear", id, { prefix: "[]" }), 3);
    assertEquals((await s.keys("", {}, copy)).length, 3);
    assertEquals((await s.ask("test", id)).at(-1).state, "off");
  } finally {
    child.kill();
    await child.status;
    await Deno.remove(file);
  }
} });
