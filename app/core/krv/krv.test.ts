import { assert, assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import { fromFileUrl, join, toFileUrl } from "jsr:@std/path@1";
import type { Model } from "./model.ts";
import type { Any } from "./shape.ts";
import { addMigration, changeTables, moduleOf } from "./source.ts";
import { field, newTable } from "./model.ts";

const general = { before: true, daily: false, keep: 10 };
const TABLES = `import { defineKRV } from "@da/deno-krv";
import { users } from "./users.ts";

// The shop.
export const config = defineKRV({
  tables: [
    users, // people
    {
      key: ["orders", "{orderId}"],
      schema: {
        id: "{orderId}",
        userId: "{users.userId}", // who bought
        status: ["|new|", "|paid|"],
        /* In euros. */
        total: "number",
      },
      indexes: { byStatus: { fields: ["status"] } },
    },
  ],
});
`;
const USERS = `export const users = {
  key: ["users", "{userId}"],
  schema: { id: "{userId}", name: "string", "email&": "string", "password*?": "string" },
  indexes: { byEmail: { fields: ["email"], unique: true, using: "#" } },
} as const;
`;
const APP = `import { openKRV } from "@da/deno-krv";
import { config } from "./schema.ts";

/** The database. */
export const db = await openKRV({
  ...config,
  path: Deno.env.get("SHOP_DB") ?? "./data/shop.db",
});
`;

/** The service on a project, as Brisa runs it. */
async function start(files: Record<string, string>, aliases?: (root: string) => Record<string, string>) {
  const root = await Deno.realPath(await Deno.makeTempDir({ prefix: "krv" })), state = await Deno.realPath(await Deno.makeTempDir({ prefix: "krv-state" }));
  const at = (path: string) => join(root, path), here = fromFileUrl(new URL(".", import.meta.url));
  for (const [path, text] of Object.entries(files)) { await Deno.mkdir(join(at(path), ".."), { recursive: true }); await Deno.writeTextFile(at(path), text); }
  // As Brisa does it (src/krv.rs).
  const map = join(state, "imports.json"), own = JSON.parse((await Deno.readTextFile(join(here, "deno.jsonc"))).replace(/^ *\/\/.*$/m, "")).imports;
  if (aliases) await Deno.writeTextFile(map, JSON.stringify({ imports: { ...own, "@da/deno-krv": new URL("./shim.ts", import.meta.url).href, ...aliases(toFileUrl(root).href) } }));
  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", "--no-prompt", "--no-lock", "--unstable-kv", ...(aliases ? ["--no-config", "--import-map", map] : ["--config", join(here, "deno.jsonc")]), `--allow-read=${root},${state},${here}`, `--allow-write=${root},${state}`, `--deny-write=${at(".git")}`, "--allow-env", join(here, "main.ts"), root, state],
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
  return {
    root, state, ask, read: (path: string) => Deno.readTextFileSync(at(path)), write: (path: string, text: string) => Deno.writeTextFileSync(at(path), text), at,
    rows: async (key: string, table: string, where = "", more = {}) => (await ask("rows", key, { page: { table, where, filter: "", reverse: false, deleted: false, offset: 0, ...more } })).rows as Any[],
    [Symbol.asyncDispose]: async () => { await input.close(); await child.status; await reading; await Deno.remove(root, { recursive: true }); await Deno.remove(state, { recursive: true }); },
  };
}
const shop = () => start({ "deno.json": "{}", "src/db/schema.ts": TABLES, "src/db/users.ts": USERS, "src/db/mod.ts": APP });
const DB = "data/shop.db";
async function filled() {
  const s = await shop();
  await s.ask("choose", "none", { choice: { create: DB } });
  const [, user] = await s.ask("insert", DB, { table: "users", cells: { name: "Ivy", email: "ivy@mail.example", password: "tulip" } });
  const [, order] = await s.ask("insert", DB, { table: "orders", cells: { userId: user, status: "new", total: "12" } });
  return Object.assign(s, { user, order });
}
const change = (model: Model, table: string, to: (t: Model[number]) => Model[number]) => model.map((t) => (t.name === table ? to(t) : t));

Deno.test("finds the code of a project, and makes its database", async () => {
  await using s = await shop();
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.name]), [["none", DB]]);
  const none = await s.ask("project", "none");
  assertEquals(none.paths, { tables: "src/db/schema.ts", migrations: "src/db/migrations", app: "src/db/mod.ts" });
  assertEquals(none.model.map((t: Any) => t.name), ["users", "orders"]);
  assertEquals((await s.ask("choose", "none", { choice: { create: DB } })).id, DB);
  assertEquals((await s.ask("databases")).all.map((d: Any) => [d.id, d.main]), [[DB, true]]);
  assertMatch(s.read("data/.gitignore"), /shop\.db\*/);
  const p = await s.ask("project", DB);
  assertEquals([p.loose, p.changed, p.main, p.model.filter((t: Any) => t.fixed)], [false, [], true, []]);
});

Deno.test("adds, reads, changes and deletes rows by the rules of the tables", async () => {
  await using s = await filled();
  const [row] = await s.rows(DB, "users", '{ email: "ivy@mail.example" }');
  assertEquals(row.values.name, "Ivy");
  assert(row.values.password !== "tulip");
  assert(await s.ask("compare", DB, { key: row.key, field: "password", plain: "tulip" }));
  await s.ask("save", DB, { table: "orders", changes: [{ key: ["orders", s.order], version: (await s.rows(DB, "orders"))[0].version, cells: { status: "paid", total: "9.5" } }] });
  assertEquals((await s.rows(DB, "orders", '{ status: "paid" }')).map((r) => r.values.total), [9.5]);
  await assertRejects(() => s.ask("insert", DB, { table: "orders", cells: { userId: "nobody", status: "new", total: "1" } }));
  await assertRejects(() => s.ask("insert", DB, { table: "orders", cells: { userId: s.user, status: "lost", total: "1" } }));
  assertEquals(await s.ask("refs", DB, { table: "users", key: row.key }), [{ table: "orders", field: "userId", count: 1, required: true }]);
  await assertRejects(() => s.ask("delete", DB, { key: row.key }));
  await s.ask("delete", DB, { key: row.key, options: { cascade: true } });
  assertEquals(await s.rows(DB, "orders"), []);
});

Deno.test("a change of the tables edits only its lines, takes the rows along and can be undone", async () => {
  await using s = await filled();
  const { model } = await s.ask("project", DB), files = () => ["src/db/schema.ts", "src/db/users.ts", "src/db/mod.ts"].map(s.read), before = files();
  const next = change(model, "orders", (t) => ({ ...t, fields: [...t.fields.map((f) => (f.name === "total" ? { ...f, name: "amount" } : f)), field({ name: "note", optional: true })] }));
  const code = `import type { KrvMigration } from "@da/deno-krv";
export default { url: import.meta.url, up: async (db) => {
  for await (const { key, value: row } of db.raw.list<any>({ prefix: ["orders"] })) { row.amount = row.total; delete row.total; await db.raw.set(key, row); }
} } satisfies KrvMigration;
`;
  assertEquals((await s.ask("check", DB, { model: next })) !== null, true);
  await s.ask("apply", DB, { model: next, name: "2026-12-23--001--rename-total", code });
  assertEquals(s.read("src/db/schema.ts"), TABLES.replace('total: "number",', 'amount: "number",\n        "note?": "string",'));
  assertEquals(s.read("src/db/users.ts"), USERS);
  assertEquals(s.read("src/db/mod.ts"), APP.replace('shop.db",\n', 'shop.db",\n  migrations: [\n    import("./migrations/2026-12-23--001--rename-total.ts"),\n  ],\n'));
  assertEquals((await s.rows(DB, "orders"))[0].values.amount, 12);
  const p = await s.ask("project", DB);
  assert(p.undo && p.migrations[0].at);
  await s.ask("undo", DB);
  assertEquals(files(), before);
  assertEquals((await s.rows(DB, "orders"))[0].values.total, 12);
});

Deno.test("a migration that fails leaves the files and the rows as they were", async () => {
  await using s = await filled();
  const { model } = await s.ask("project", DB), rows = await s.rows(DB, "orders");
  const code = `export default { url: import.meta.url, up: async (db) => { await db.raw.delete(["users", ${JSON.stringify(s.user)}]); throw new Error("no luck"); } };\n`;
  await assertRejects(() => s.ask("apply", DB, { model: change(model, "users", (t) => ({ ...t, fields: [...t.fields, field({ name: "age", kind: "number" })] })), name: "2026-12-23--001--age", code }), Error, "no luck");
  assertEquals([s.read("src/db/schema.ts"), s.read("src/db/users.ts"), s.read("src/db/mod.ts")], [TABLES, USERS, APP]);
  assertEquals([...Deno.readDirSync(s.at("src/db/migrations"))], []);
  assertEquals(await s.rows(DB, "orders"), rows);
  assertEquals((await s.rows(DB, "users")).length, 1);
});

Deno.test("looking at a database that is behind changes nothing", async () => {
  await using s = await filled();
  await Deno.mkdir(s.at("src/db/migrations"));
  s.write("src/db/migrations/2026-12-23--001--late.ts", `export default { url: import.meta.url, up: async () => {} };\n`);
  s.write("src/db/schema.ts", TABLES.replace('total: "number"', 'total: "number",\n        "note?": "string"'));
  const p = await s.ask("project", DB);
  assertEquals([p.migrations[0].at, p.changed], [null, ["orders"]]);
  assertEquals((await s.rows(DB, "orders")).length, 1);
  await assertRejects(() => s.ask("insert", DB, { table: "users", cells: { name: "Leo", email: "leo@mail.example" } }), Error, "pending");
  assertEquals((await s.ask("project", DB)).migrations[0].at, null);
  await s.ask("migrate", DB);
  assert((await s.ask("project", DB)).migrations[0].at);
  await s.ask("insert", DB, { table: "users", cells: { name: "Leo", email: "leo@mail.example" } });
});

Deno.test("a refresh sees what the app did to the database", async () => {
  await using s = await filled();
  await Deno.mkdir(s.at("src/db/migrations"));
  s.write("src/db/migrations/2026-12-23--001--late.ts", `export default { url: import.meta.url, up: async () => {} };\n`);
  const at = async () => (await s.ask("project", DB)).migrations[0].at;
  assertEquals(await at(), null);
  const version = await s.ask("version", DB);
  // Looking does not count.
  await s.rows(DB, "users");
  assertEquals(await s.ask("version", DB), version);
  const kv = await Deno.openKv(s.at(DB));
  await kv.set(["__krv", "migrations", "2026-12-23--001"], { id: "2026-12-23--001", fileName: "2026-12-23--001--late.ts", appliedAt: 5, durationMs: 1 });
  kv.close();
  assert(await s.ask("version", DB) !== version);
  // What was asked just before is still answered.
  const [rows] = await Promise.all([s.rows(DB, "users"), s.ask("refresh", DB)]);
  assertEquals([rows.length, await at()], [1, 5]);
});

Deno.test("backs up, restores and keeps only so many", async () => {
  await using s = await filled();
  await s.ask("snapshot", DB);
  await s.ask("empty", DB);
  assertEquals(await s.rows(DB, "users"), []);
  const [last, first] = await s.ask("backups", DB);
  assertEquals([first.why, first.rows, first.since, last.why], ["By hand", 2, 2, "Before it was cleared"]);
  await s.ask("return", DB, { name: first.name });
  assertEquals((await s.rows(DB, "users", '{ email: "ivy@mail.example" }')).length, 1);
  for (let i = 0; i < 3; i++) await s.ask("empty", DB, { general: { ...general, keep: 2 } });
  assertEquals((await s.ask("backups", DB)).map((b: Any) => b.why), ["Before it was cleared", "Before it was cleared", "By hand"]);
  const file = await s.ask("export", DB, { password: "tulip" });
  await s.ask("fill", DB, { tables: ["orders", "users"], count: 5 });
  assertEquals((await s.ask("tables", DB)).map((t: Any) => t.count), [5, 5]);
  await s.ask("import", DB, { data: file, password: "tulip" });
  assertEquals(await s.rows(DB, "users"), []);
});

Deno.test("the test finds what does not fit", async () => {
  await using s = await filled();
  assertEquals((await s.ask("test", DB)).map((c: Any) => c.state), ["good", "good", "good", "good", "good", "good"]);
  const kv = await Deno.openKv(s.at(DB)), key = ["orders", s.order], { value } = await kv.get<Any>(key);
  await kv.set(key, { ...value, userId: "gone", total: "12" });
  kv.close();
  assertEquals((await s.ask("test", DB)).map((c: Any) => c.state), ["good", "good", "bad", "bad", "good", "good"]);
});

Deno.test("runs calls on the database that shows, asks before a change and can be stopped", async () => {
  await using s = await filled();
  await s.ask("choose", "none", { choice: { create: "data/other.db" } });
  const run = (key: string, text: string, write = false) => s.ask("run", key, { name: "Call", text: `import { db } from "../mod.ts";\n${text}`, write });
  const found = await run(DB, `console.log("hi");\ndb.list(["orders"], { where: { total: 12 } }); // these`);
  assertEquals([found.rows.length, found.log, found.used], [1, ["hi"], { orders: "read" }]);
  assertEquals((await run("data/other.db", 'db.list(["orders"])')).rows, []);
  await assertRejects(() => run(DB, 'db.insert(["users"], { name: "Leo", email: "leo@mail.example" })'), Error, "writes");
  assertEquals((await run(DB, 'db.insert(["users"], { name: "Leo", email: "leo@mail.example" })', true)).used, { users: "changed" });
  const endless = assertRejects(() => run(DB, "while (true) {}"), Error, "stopped");
  await new Promise((r) => setTimeout(r, 700));
  await s.ask("stop", DB);
  await endless;
  // It cannot leave the project, nor use the network.
  await assertRejects(() => run(DB, 'Deno.readTextFileSync("/etc/hostname")'), Error, "read access");
  await assertRejects(() => run(DB, 'await fetch("https://mail.example")'), Error, "net access");
});

Deno.test("tries changes on a copy, and gives them to the project", async () => {
  await using s = await filled();
  const id = await s.ask("copy", DB), p = await s.ask("project", id), before = s.read("src/db/schema.ts");
  await s.ask("empty", id);
  assertEquals((await s.rows(DB, "users")).length, 1);
  await s.ask("apply", id, { model: change(p.model, "users", (t) => ({ ...t, fields: [...t.fields, field({ name: "age", kind: "number", optional: true })] })), name: "", code: "" });
  assertEquals([s.read("src/db/schema.ts"), s.read("src/db/users.ts")], [before, USERS]);
  assert((await s.ask("project", id)).ahead);
  assertEquals(await s.ask("keep", id), DB);
  assertEquals(s.read("src/db/users.ts"), USERS.replace('"password*?": "string" }', '"password*?": "string", "age?": "number" }'));
  assertEquals((await s.ask("project", DB)).changed, ["users"]);
  await s.ask("forget", id);
  assertEquals((await s.ask("databases")).all.length, 1);
});

Deno.test("starts a project from nothing, and from the file of another one", async () => {
  await using s = await start({ "main.ts": "" });
  await s.ask("choose", "none", { choice: { create: "krv/local.db" } });
  const model = [newTable("notes", 0, 0, [field({ name: "text" })])];
  await s.ask("apply", "krv/local.db", { model, name: "", code: "" });
  assertEquals((await s.ask("project", "krv/local.db")).main, true);
  assertEquals(JSON.parse(s.read("deno.json")), { imports: { "@da/deno-krv": "jsr:@da/deno-krv@^1.5.3" }, unstable: ["kv"] });
  await s.ask("insert", "krv/local.db", { table: "notes", cells: { text: "Hello" } });
  await using t = await start({});
  Deno.copyFileSync(s.at("krv/local.db"), t.at("notes.db"));
  if (await Deno.stat(s.at("krv/local.db-wal")).catch(() => null)) Deno.copyFileSync(s.at("krv/local.db-wal"), t.at("notes.db-wal"));
  const { loose, model: guessed } = await t.ask("project", "notes.db");
  assertEquals([loose, guessed.map((x: Any) => x.name)], [true, ["notes"]]);
  await t.ask("adopt", "notes.db");
  const p = await t.ask("project", "notes.db");
  assertEquals([p.loose, p.main, p.own], [false, true, true]);
  assertEquals((await t.rows("notes.db", "notes"))[0].values.text, "Hello");
});

Deno.test("moves the code and the database, with what refers to them", async () => {
  await using s = await filled();
  await s.ask("paths", "", { paths: { tables: "krv/tables.ts" } });
  assertMatch(s.read("krv/tables.ts"), /from "\.\.\/src\/db\/users\.ts"/);
  assertMatch(s.read("src/db/mod.ts"), /from "\.\.\/\.\.\/krv\/tables\.ts"/);
  const [{ name }] = (await s.ask("snapshot", DB), await s.ask("backups", DB));
  assertEquals((await s.ask("move", DB, { path: "krv/shop.db" })), "krv/shop.db");
  assertEquals((await s.ask("backups", "krv/shop.db")).map((b: Any) => b.name), [name]);
  assertMatch(s.read("src/db/mod.ts"), /\?\? "\.\/krv\/shop\.db"/);
  assertEquals((await s.rows("krv/shop.db", "users", '{ email: "ivy@mail.example" }')).length, 1);
  await assertRejects(() => s.ask("choose", "", { choice: { path: s.at("deno.json") } }), Error, "not a Deno KV database");
});

Deno.test("reads tables, migrations and the path of an app that opens its database in a function", async () => {
  const db = "app/core/src/shared/modules/db/", migration = (name: string) => `export default { url: import.meta.url, up: async () => {} };\n// ${name}\n`;
  await using p = await start({
    "app/core/deno.json": `{ "imports": { "shared/": "./src/shared/" } }`,
    "app/core/src/shared/consts/main.ts": `export * from "./db.ts";\n`,
    "app/core/src/shared/consts/db.ts": `export const DB_FILE = "shop.db";\n`,
    "app/core/src/server.ts": `throw new Error("The app must not run.");\n`,
    [`${db}users.ts`]: USERS,
    [`${db}tables.ts`]: `import { users } from "shared/modules/db/users.ts";\n\nexport const TABLES = [\n  users,\n  { key: ["posts", "{postId}"], schema: { id: "{postId}", title: "title" } }, // news\n] as const;\n`,
    [`${db}validators.ts`]: `export const VALIDATORS = { title: ["string", (v: string) => v.length < 10] } as const;\n`,
    [`${db}migrations/main.ts`]: `export const MIGRATIONS = [\n  import("./all/2026-01-01--001--first.ts"),\n];\nexport const DEVELOPMENT_MIGRATIONS = [...MIGRATIONS, import("./development/2026-01-02--001--seed.ts")];\n`,
    [`${db}migrations/all/2026-01-01--001--first.ts`]: migration("first"),
    [`${db}migrations/development/2026-01-02--001--seed.ts`]: migration("seed"),
    [`${db}db.module.ts`]: `import { defineKRV, openKRV } from "@da/deno-krv";
import "../../../server.ts";
import { getServer } from "../../../server.ts";
import { DB_FILE } from "shared/consts/main.ts";
import { TABLES } from "shared/modules/db/tables.ts";
import { VALIDATORS } from "./validators.ts";
import { DEVELOPMENT_MIGRATIONS, MIGRATIONS } from "./migrations/main.ts";

export const dbModule = () => {
  let database;
  const load = async (envs: { version: string }) => {
    const server = getServer();
    const pathname = \`./\${DB_FILE}\`;

    const dbConfig = defineKRV({
      validators: VALIDATORS,
      tables: TABLES,
    });

    database = await openKRV({
      ...dbConfig,
      path: pathname,
      migrations:
        Deno.env.get("SHOP_VERSION") !== "live"
          ? DEVELOPMENT_MIGRATIONS
          : MIGRATIONS,
    });
  };
  return { load, get: () => database };
};
`,
  }, (root) => ({ "shared/": `${root}/app/core/src/shared/` }));
  assertEquals((await p.ask("databases")).all, [{ id: "none", name: "app/core/shop.db", detail: "not created yet", remote: false, copy: false, main: false, ready: true }]);
  const { id } = await p.ask("choose", "", { choice: { create: "app/core/shop.db" } });
  const now = await p.ask("project", id);
  assertEquals(now.model.map((t: Any) => [t.name, t.fixed]), [["users", undefined], ["posts", undefined]]);
  assertEquals(now.migrations.map((m: Any) => m.file.replace(db, "")), ["migrations/all/2026-01-01--001--first.ts", "migrations/development/2026-01-02--001--seed.ts"]);
  assert(now.migrations.every((m: Any) => m.at));
  await p.ask("insert", id, { table: "posts", cells: { title: "One" } });
  await assertRejects(() => p.ask("insert", id, { table: "posts", cells: { title: "Longer than ten" } }));

  // A change goes where the table is written, and its migration in the list that both have.
  const code = (name: string) => ({ name, code: migration(name) }), was = p.read(`${db}db.module.ts`);
  await p.ask("apply", id, { model: change(now.model, "posts", (t) => ({ ...t, fields: [...t.fields, field({ name: "note", optional: true })] })), ...code("2026-01-03--001--add-note") });
  assertMatch(p.read(`${db}tables.ts`), /"note\?": "string"[^]*\/\/ news/);
  assertMatch(p.read(`${db}migrations/main.ts`), /first.ts"\),\n  import\(".\/all\/2026-01-03--001--add-note.ts"\),\n\];/);
  assertEquals(p.read(`${db}db.module.ts`), was);
  assertEquals((await p.ask("project", id)).migrations.length, 3);

  // A copy has code of its own, also where it is named in full.
  const copy = await p.ask("copy", id), model = (await p.ask("project", copy)).model;
  await p.ask("apply", copy, { model: change(model, "users", (t) => ({ ...t, fields: [...t.fields, field({ name: "age", kind: "number", optional: true })] })), name: "", code: "" });
  assert((await p.ask("project", copy)).model[0].fields.some((f: Any) => f.name === "age"));
  assertEquals(p.read(`${db}users.ts`), USERS);
  await p.ask("keep", copy);
  assertMatch(p.read(`${db}users.ts`), /"age\?": "number"/);
  await p.ask("migrate", id);

  // The app has no `db` to import: a call gets it all the same.
  const answer = await p.ask("run", id, { name: "Call", text: `import { db } from "../db.module.ts";\nimport { DB_FILE } from "shared/consts/main.ts";\n(await db.list(["posts"])).map((x: any) => x.title + DB_FILE);`, write: false });
  assertEquals(answer.rows, [{ value: "Oneshop.db" }]);

  // Only the app can tell which list it uses.
  p.write(`${db}db.module.ts`, was.replace('Deno.env.get("SHOP_VERSION") !== "live"', 'envs.version === "development"'));
  assertEquals((await p.ask("project", id)).migrations.map((m: Any) => !!m.at), [true, true, true]);

  // Two lists apart, with some of the same: a database is of the one that it ran.
  const seed = "2026-01-02--001--seed.ts", first = "2026-01-01--001--first.ts", note = "2026-01-03--001--add-note.ts";
  for (const [name, files] of [["development", [first, seed, note]], ["production", ["2026-01-01--002--live.ts", first, note]]] as const) {
    Deno.mkdirSync(p.at(`${db}migrations/${name}`), { recursive: true });
    for (const f of files) p.write(`${db}migrations/${name}/${f}`, migration(f));
    p.write(`${db}migrations/${name}/main.ts`, `export const ${name.toUpperCase()}_MIGRATIONS = [\n${files.map((f) => `  import("./${f}"),\n`).join("")}];\n`);
  }
  p.write(`${db}migrations/main.ts`, `export * from "./development/main.ts";\nexport { PRODUCTION_MIGRATIONS as MIGRATIONS } from "./production/main.ts";\n`);
  const own = await p.ask("project", id);
  assertEquals(own.migrations.map((m: Any) => [m.file.replace(`${db}migrations/`, ""), !!m.at]), [first, seed, note].map((f) => [`development/${f}`, true]));
  await p.ask("apply", id, { model: change(own.model, "posts", (t) => ({ ...t, fields: [...t.fields, field({ name: "tag", optional: true })] })), ...code("2026-01-04--001--add-tag") });
  for (const name of ["development", "production"]) {
    assertMatch(p.read(`${db}migrations/${name}/main.ts`), /add-note.ts"\),\n  import\("\.\/2026-01-04--001--add-tag.ts"\),\n\];/);
    assertMatch(p.read(`${db}migrations/${name}/2026-01-04--001--add-tag.ts`), /up/);
  }
  assertEquals((await p.ask("project", id)).migrations.length, 4);
  // A new one starts with those for development.
  const next = await p.ask("choose", "", { choice: { create: "app/core/new.db" } });
  assertEquals((await p.ask("project", next.id)).migrations.every((m: Any) => m.at && m.file.includes("/development/")), true);
  assertEquals(own.environments, { all: ["development", "production"], now: "development" });
  // Unless one is chosen: for a database, or before there is one.
  await p.ask("set", next.id, { options: { environment: "production" } });
  const live = await p.ask("project", next.id);
  assertEquals(live.paths.migrations, `${db}migrations/production`);
  assertEquals([live.environments.now, live.migrations.length, live.migrations.filter((m: Any) => !m.at).map((m: Any) => m.name)], ["production", 4, ["2026-01-01--002--live"]]);
  assertEquals((await p.ask("project", await p.ask("copy", next.id))).environments.now, "production");
  await p.ask("set", next.id, { options: { environment: "" } });
  assertEquals((await p.ask("project", next.id)).environments.now, "development");
  await p.ask("set", "none", { options: { environment: "production" } });
  const other = await p.ask("choose", "", { choice: { create: "app/core/live.db" } });
  assertEquals((await p.ask("project", other.id)).migrations.every((m: Any) => m.at && m.file.includes("/production/")), true);
  assertEquals((await p.ask("project", id)).environments.now, "development");

  // Its setup is answered with what was found.
  const asked = await p.ask("setup", id, { paths: {} });
  assertEquals([asked.tables, asked.error, asked.fits, asked.listed, asked.migrations, asked.environments.now], [["users", "posts"], "", { loose: false, pending: 0 }, true, 4, "development"]);
  assertEquals((await p.ask("setup", id, { paths: {}, environment: "production" })).fits.pending, 1);

  // Only up to one of those that are missing. The others wait, and what another environment ran is told apart.
  await p.ask("set", id, { options: { environment: "production" } });
  p.write(`${db}migrations/production/2026-01-05--001--later.ts`, migration("later"));
  p.write(`${db}migrations/production/main.ts`, p.read(`${db}migrations/production/main.ts`).replace("\n];", `\n  import("./2026-01-05--001--later.ts"),\n];`));
  const waiting = async () => (await p.ask("project", id)).migrations.filter((m: Any) => m.at === null).map((m: Any) => m.name);
  assertEquals(await waiting(), ["2026-01-01--002--live", "2026-01-05--001--later"]);
  assertEquals((await p.ask("project", id)).others.map((m: Any) => m.name), ["2026-01-02--001--seed"]);
  assertMatch((await p.ask("migrate", id, { upTo: "2026-01-01--002--live" })).backup, /./);
  assertEquals(await waiting(), ["2026-01-05--001--later"]);
  await p.ask("migrate", id);
  assertEquals(await waiting(), []);
  // Cleared, it is as a new one of the same environment, and all of them can run again.
  await p.ask("set", id, { options: { environment: "" } });
  await p.ask("empty", id);
  const cleared = await p.ask("project", id);
  assertEquals([cleared.environments.now, cleared.others, (await waiting()).length], ["production", [], cleared.migrations.length]);
  await p.ask("migrate", id);
  assertEquals(await waiting(), []);
  assertEquals((await p.ask("databases")).all.filter((d: Any) => !d.copy).map((d: Any) => d.ready), [false, false, false]);
});

Deno.test("sets up a database: finds what could be its code, and a file without an extension", async () => {
  await using s = await start({
    "src/db/schema.ts": TABLES, "src/db/users.ts": USERS, "src/db/mod.ts": APP, "src/db/migrations/2026-01-01--001--first.ts": "export default { url: import.meta.url, up: async () => {} };\n",
    "other/tables.ts": `import { defineKRV } from "@da/deno-krv";\nexport default defineKRV({ tables: [{ key: ["notes", "{noteId}"], schema: { id: "{noteId}", text: "string" } }] });\n`,
    "other/broken.ts": `import { defineKRV } from "@da/deno-krv";\nthrow new Error("Not today.");\ndefineKRV({ tables: [] });\n`,
    "LICENSE": "SQLite format 3, or not.", "README.md": "",
  });
  const first = await s.ask("setup", "none", { paths: {} });
  assertEquals(first.found, { tables: ["other/broken.ts", "other/tables.ts", "src/db/schema.ts"], app: ["src/db/mod.ts"], migrations: ["src/db/migrations"] });
  assertEquals((await s.ask("setup", "none", { paths: { tables: "other/tables.ts" } })).tables, ["notes"]);
  assertMatch((await s.ask("setup", "none", { paths: { tables: "other/broken.ts" } })).error, /Not today/);
  await assertRejects(() => s.ask("setup", "none", { paths: { tables: "../x.ts" } }));

  const id = await s.ask("ready", "none", { paths: { tables: "src/db/schema.ts", migrations: "src/db/migrations" }, options: { name: "Shop", before: "off" }, create: "data/shop" });
  assertEquals(id, "data/shop");
  const [it] = (await s.ask("databases")).all.filter((d: Any) => d.id === id);
  assertEquals([it.name, it.ready], ["Shop", true]);
  assertEquals((await s.ask("project", id)).options.before, "off");
  assertEquals(JSON.parse(s.read("brisa.json")).krv.tables, "src/db/schema.ts");
  await assertRejects(() => s.ask("ready", "none", { paths: {}, options: { name: "Other" }, create: "data/shop" }));
  assertEquals((await s.ask("project", id)).options.name, "Shop");
  // Found again by who never opened it.
  await s.ask("forget", id);
  assert(!(await s.ask("databases")).all.some((d: Any) => d.id === id));
  Deno.renameSync(s.at("data/shop"), s.at("data/moved"));
  assert((await s.ask("databases")).all.some((d: Any) => d.id === "data/moved" && !d.ready));
});

Deno.test("edits lists and objects in their own style", () => {
  const edit = (text: string, old: Model, now: Model) => changeTables({ read: () => text, resolve: (_, s) => s }, "t.ts", old, now)["t.ts"];
  const a = newTable("a", 0, 0, [field({ name: "x" }), field({ name: "y", kind: "number" })]), b = newTable("b", 0, 0);
  const text = `defineKRV({ tables: [
  { key: ["a", "{aId}"], schema: { id: "{aId}", x: "string", y: "number" } }, // first
  // The second.
  { key: ["b", "{bId}"], schema: { id: "{bId}" } }
] });`;
  assertEquals(edit(text, [a, b], [{ ...a, fields: [a.fields[0], a.fields[2]] }, b]), text.replace(' x: "string",', ""));
  assertEquals(edit(text, [a, b], [a]), `defineKRV({ tables: [
  { key: ["a", "{aId}"], schema: { id: "{aId}", x: "string", y: "number" } }, // first
] });`);
  assertMatch(edit(text, [a, b], [a, b, newTable("c", 0, 0)]), /schema: \{ id: "\{bId\}" \} \},\n  \{\n    key: \["c", "\{cId\}"\],/);
  const app = 'export const db = await openKRV({ ...config, path: "./a.db" });';
  assertEquals(addMigration({ read: () => app, resolve: (_, s) => s }, "mod.ts", () => "./m/1.ts")["mod.ts"], 'export const db = await openKRV({ ...config, path: "./a.db",\n  migrations: [\n    import("./m/1.ts"),\n  ],\n});');
  assertEquals(moduleOf('import { a } from "../a.ts";\nawait a();\na(1);', (x) => `file:///p/${x.slice(3)}`), 'import { a } from "file:///p/a.ts";\nawait a();\nexport default await (a(1));');
});
