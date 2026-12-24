/** Where TODO comments are found, by the comment syntax of each language. */
import { scanTodos } from "./scan.ts";

const found = (path: string, doc: string) => scanTodos(path, doc).map((t) => `${t.word}|${t.who}|${t.text}|${t.line}:${t.column}`);
const equal = (path: string, doc: string, expected: string[]) => {
  const actual = found(path, doc);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${path}: ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
};

Deno.test("line and block comments, with a name", () => {
  equal("a.ts", `//TODO a\nconst x = "// TODO no"; // FIXME: b\n/* TODO(z): c */`, ["TODO||a|1:2", "FIXME||b|2:27", "TODO|z|c|3:3"]);
  equal("a.tsx", "<p>Don't</p> {/* TODO: x */}", ["TODO||x|1:17"]);
});

Deno.test("strings, templates and regular expressions are not comments", () => {
  equal("a.ts", "const r = /\"/; // TODO q\n`\n// TODO no\n`", ["TODO||q|1:18"]);
  equal("a.sh", 'echo "# TODO no" $# TODO\n# TODO k', ["TODO||k|2:2"]);
  equal("a.rs", "let c = '\"'; // TODO x", ["TODO||x|1:16"]);
});

Deno.test("only the whole word, at the start of a comment line", () => {
  equal("a.ts", "// TODO_LIST\n// TODO\r\n// a TODO\n// todo x\nTODO", ["TODO|||2:3"]);
});

Deno.test("lines indented deeper than the word go on with it", () => {
  equal("a.ts", "/**\n * @todo d\n *   more\n * end\n */", ["TODO||d more|2:3"]);
  equal("a.ts", "  // TODO: d\n  //   more\n  // end", ["TODO||d more|1:5"]);
  equal("a.ts", "// TODO: d\nrun(); //   no", ["TODO||d|1:3"]);
});

Deno.test("each language has its own comments", () => {
  equal("a.css", "// TODO no\n/* TODO y */", ["TODO||y|2:3"]);
  equal("a.php", "#[TODO]\n# TODO k\n<!-- FIXME m -->", ["TODO||k|2:2", "FIXME||m|3:5"]);
  equal("a.lua", "--[[ TODO: x\n  more\n]] -- TODO y", ["TODO||x|1:5", "TODO||y|3:6"]);
  equal("a.sql", "a int, -- TODO x", ["TODO||x|1:10"]);
  equal("a.py", '"""\n# TODO no\n"""\n# TODO x', ["TODO||x|4:2"]);
  equal("a.yaml", "a: b#c # TODO x", ["TODO||x|1:9"]);
  equal("x/Dockerfile", "# TODO d", ["TODO||d|1:2"]);
  equal("a.md", "# TODO\n<!-- TODO e -->", ["TODO||e|2:5"]);
  equal("a.vue", "<!-- TODO a -->\n<script>\n// TODO b\n</script>", ["TODO||a|1:5", "TODO||b|3:3"]);
  equal("a.txt", "// TODO no", []);
});

Deno.test("marks cover the text of each line", () => {
  const doc = "/* TODO: one\n     two */";
  const text = scanTodos("a.ts", doc)[0].marks.map((m) => doc.slice(m.from, m.to));
  if (text.join("|") !== "TODO: one|two") throw new Error(text.join("|"));
});
