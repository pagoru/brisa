import { javascriptLanguage, tsxLanguage, typescriptLanguage } from "@codemirror/lang-javascript";
import { php } from "@codemirror/lang-php";
import { rust } from "@codemirror/lang-rust";
import { assertEquals } from "jsr:@std/assert";
import { HOLE, type Host, hostOf } from "./hostStrings";
import { sqlMarks, sqlWordAt } from "./sqlStrings";
import { isSql } from "./sqlText";

const PARSERS = { js: typescriptLanguage.parser, php: php().language.parser, rust: rust().language.parser };
const slicer = (code: string) => (from: number, to: number) => code.slice(from, to);

/** `text:kind` of each colored part, without the plain ones. */
const painted = (host: Host, code: string, parser = PARSERS[host]) =>
  sqlMarks(parser.parse(code), slicer(code), host)
    .filter((mark) => mark.kind !== "text")
    .map((mark) => `${code.slice(mark.from, mark.to)}:${mark.kind}`);
const text = (host: Host, code: string) =>
  sqlMarks(PARSERS[host].parse(code), slicer(code), host).map((mark) => code.slice(mark.from, mark.to)).join(" ");

Deno.test("statements are SQL, in any case and after comments", () => {
  for (const sql of [
    "SELECT * FROM users", "select id, name from users where id = 1", "  \n SELECT u.name n FROM users u", "Select * From users",
    "SELECT name username FROM users", "select distinct name from a join b using (id)", "SELECT 1", "SELECT NOW()", "select count(*) from t",
    "-- all of them\nSELECT id FROM t", "/* x */ select id from t", "(SELECT a FROM b) UNION (SELECT c FROM d)",
    `SELECT ${HOLE}${HOLE} FROM ${HOLE}`, "SELECT CASE WHEN a THEN b ELSE c END FROM t", "select `from` from `select`", 'SELECT "from" FROM b', "SELECT 'from' x FROM b",
    "INSERT INTO users (id) VALUES (1)", "insert ignore into users set id = 1", "INSERT INTO a SELECT * FROM b", "REPLACE INTO t VALUES (1)",
    "UPDATE users SET name = ?", "update users u join b on b.id = u.id set u.name = 'x'", `UPDATE t SET ${HOLE} WHERE id = 1`, "UPDATE `my table` SET a=1",
    "DELETE FROM users WHERE id = 1", "delete from users", "DELETE u FROM users u WHERE 1",
    "WITH a AS (SELECT 1) SELECT * FROM a", "with recursive t(n) as (select 1) select n from t",
    "CREATE TABLE users (id INT)", "create table if not exists users (id int)", "CREATE UNIQUE INDEX i ON t (a)", "CREATE OR REPLACE VIEW v AS SELECT 1",
    "ALTER TABLE t ADD COLUMN a INT", "alter table t drop column a", "DROP TABLE IF EXISTS t", "drop table t", "TRUNCATE TABLE t", "TRUNCATE t",
  ]) assertEquals([sql, isSql(sql)], [sql, true]);
});

Deno.test("sentences that start with a SQL word are not", () => {
  for (const prose of [
    "Select an option", "Select an option from the list", "select an option from the list", "Select items from list", "select items from your cart",
    "Select a file from disk", "SELECT AN OPTION FROM THE LIST", "Select", "Select 2 items", "select", "selected from a list",
    "Update failed", "Update the settings", "Update your profile and set a password", "update available", "Updated users set x = 1",
    "Insert into the slot", "Insert a coin", "Delete", "Delete from cart", "Delete this file?", "delete from the list",
    "Replace all", "Replace into new folder", "With love", "With a view (as seen)", "Create account", "Create table", "Create user account", "Create a new table (empty)",
    "Drop files here", "drop table here please", "Alter ego", "Truncate text", "truncate text", "",
  ]) assertEquals([prose, isSql(prose)], [prose, false]);
});

Deno.test("TypeScript: strings and templates over several lines, with interpolations", () => {
  assertEquals(painted("js", 'q("SELECT id, 1 FROM t -- all")'), ["SELECT:keyword", "1:number", "FROM:keyword", "-- all:comment"]);
  const code = "q(`\n  SELECT count(*), ${a.SELECT}\n  FROM table_${name}\n  WHERE id = ${id} AND x = 'FROM'\n`)";
  assertEquals(painted("js", code), ["SELECT:keyword", "count:function", "FROM:keyword", "WHERE:keyword", "AND:keyword"]);
  assertEquals(text("js", code).includes("a.SELECT"), false);
  assertEquals(text("js", code).includes("table_ "), true);
  for (const parser of [javascriptLanguage.parser, tsxLanguage.parser]) {
    assertEquals(painted("js", "a('DROP TABLE t'); b('Update failed')", parser), ["DROP:keyword", "TABLE:keyword"]);
  }
});

Deno.test("escapes separate words, and escaped quotes are quotes", () => {
  assertEquals(painted("js", String.raw`"SELECT a\nFROM b\nWHERE c = 1\nAND d"`), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", "1:number", "AND:keyword"]);
  assertEquals(painted("js", String.raw`'SELECT a FROM b WHERE c = \'x FROM y\' OR d'`), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", "OR:keyword"]);
});

Deno.test("PHP: quotes, heredocs and nowdocs", () => {
  const values = "<?php $a = \"SELECT $id, {$row['from']} FROM b WHERE c = :from\";";
  assertEquals(painted("php", values), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", ":from:placeholder"]);
  assertEquals(/id|row/.test(text("php", values)), false);
  assertEquals(painted("php", "<?php $a = 'SELECT a FROM b LIMIT 1';"), ["SELECT:keyword", "FROM:keyword", "LIMIT:keyword", "1:number"]);
  const heredoc = "<?php $a = <<<SQL\n  SELECT a FROM $b->from WHERE {$c['or']} = 1\n  SQL;\n";
  assertEquals(painted("php", heredoc), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", "1:number"]);
  assertEquals(painted("php", "<?php $a = <<<'SQL'\nSELECT a FROM b\nSQL;\n"), ["SELECT:keyword", "FROM:keyword"]);
  assertEquals(painted("php", "<?php $a = <<<TXT\nSelect an option\nTXT;\n"), []);
});

Deno.test("Rust: plain and raw strings, with format arguments", () => {
  assertEquals(painted("rust", 'fn a() { q("SELECT {} FROM {from} WHERE a = $1"); }'), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", "$1:placeholder"]);
  assertEquals(painted("rust", 'fn a() { q(r#"SELECT "from" FROM b"#); }'), ["SELECT:keyword", "FROM:keyword"]);
  assertEquals(painted("rust", 'fn a() { q("SELECT a \\\n   FROM b"); }'), ["SELECT:keyword", "FROM:keyword"]);
});

Deno.test("placeholders, casts and names after a dot", () => {
  assertEquals(painted("js", '"SELECT a::text, t.order FROM t WHERE a = ? AND b = :id AND c = %s"').slice(1),
    ["FROM:keyword", "WHERE:keyword", "?:placeholder", "AND:keyword", ":id:placeholder", "AND:keyword", "%s:placeholder"]);
});

Deno.test("keywords complete in the SQL of a string only", () => {
  const at = (marked: string) => {
    const pos = marked.indexOf("|");
    const code = marked.replace("|", "");
    const found = sqlWordAt(PARSERS.js.parse(code), slicer(code), "js", pos);
    return found && [found.word, found.lower];
  };
  assertEquals(at('q("SELECT a FR|")'), ["FR", false]);
  assertEquals(at('q("select a from b wh|")'), ["wh", true]);
  assertEquals(at("q(`SELECT a FROM b |`)"), ["", false]);
  for (const none of ['q("Select an op|")', "q(`SELECT ${a|} FROM b`)", "q(\"SELECT a FROM b WHERE c = 'x|'\")", "q(\"SELECT a FROM b WHERE c = 'x|\")",
    'q("SELECT a FROM b WHERE b.o|")', 'q("SELECT a FROM b -- no|")', "SELECT|"]) assertEquals([none, at(none)], [none, undefined]);
});

Deno.test("which files have SQL in their strings", () => {
  assertEquals(["a.ts", "a.mjs", "a.tsx", "a.php", "a.inc", "a.rs", "a.sql", "a.py"].map(hostOf),
    ["js", "js", "js", "php", "php", "rust", undefined, undefined]);
});

Deno.test("a large file takes little time", () => {
  const code = 'const a = { b: "Select an option", c: `SELECT a FROM b WHERE c = ${d}` };\n'.repeat(5000);
  const tree = PARSERS.js.parse(code);
  const start = performance.now();
  sqlMarks(tree, slicer(code), "js", 200_000, 205_000);
  const time = performance.now() - start;
  // Far above what it takes, so a busy computer does not fail it.
  if (time > 250) throw new Error(`${time} ms for one screen`);
});

Deno.test("Drupal: tables in braces", () => {
  for (const sql of [
    "SELECT * FROM {users}", "SELECT n.nid FROM {node} n WHERE n.nid = :nid", "select u.uid from {users} u join {users_roles} r on r.uid = u.uid",
    "SELECT COUNT(*) FROM {node_field_data}, {users}", "INSERT INTO {watchdog} (uid) VALUES (1)", "UPDATE {node} SET status = 0",
    "UPDATE {node} n SET n.status = 0", "DELETE FROM {cache} WHERE cid = :cid", "DELETE FROM {cache}", "TRUNCATE {cache}", "TRUNCATE TABLE {cache}",
    "CREATE TABLE {t} (id INT)", "DROP TABLE {t}", "SELECT * FROM {other.users}", `SELECT * FROM {field_data_${HOLE}}`,
  ]) assertEquals([sql, isSql(sql)], [sql, true]);
  for (const prose of ["Update {name}", "Delete {count} items", "Select {item} from the list", "Select from { a list }"]) assertEquals([prose, isSql(prose)], [prose, false]);
  // The name is a table's even when SQL has a word like it.
  assertEquals(painted("php", "<?php db_query('SELECT * FROM {index} i WHERE i.id = :id');"), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", ":id:placeholder"]);
  assertEquals(painted("php", '<?php db_query("INSERT INTO {$table} (a) VALUES (1)");'), ["INSERT:keyword", "INTO:keyword", "VALUES:keyword", "1:number"]);
  assertEquals(painted("php", '<?php db_query("SELECT a FROM {field_$name} WHERE b = 1");'), ["SELECT:keyword", "FROM:keyword", "WHERE:keyword", "1:number"]);
  const code = "<?php db_query('SELECT * FROM {sel');";
  const at = code.indexOf("{sel") + 4;
  assertEquals(sqlWordAt(PARSERS.php.parse(code), slicer(code), "php", at), undefined);
});
