import { assertEquals } from "jsr:@std/assert@1";
import { javascript } from "@codemirror/lang-javascript";
import { EditorSelection, EditorState } from "@codemirror/state";
import { languageFor } from "./language";
import { toggleBlock, toggleComment } from "./comments";

function run(doc: string, from: number, to: number, cmd: typeof toggleComment) {
  let state = EditorState.create({ doc, selection: EditorSelection.single(from, to), extensions: [javascript({ typescript: true, jsx: true })] });
  cmd({ get state() { return state; }, dispatch: (t: any) => (state = state.update(t).state) } as any);
  return state.doc.toString();
}

Deno.test("line toggle adds one // and removes it", () => {
  const on = run("a\nb", 0, 3, toggleComment);
  assertEquals(on, "// a\n// b");
  assertEquals(run(on, 0, on.length, toggleComment), "a\nb");
});

Deno.test("inside a block comment, toggling removes the block instead of nesting", () => {
  assertEquals(run("/* a\nb */\nc", 5, 5, toggleComment), "a\nb\nc");
});

Deno.test("block toggle falls back to lines when the selection has a comment", () => {
  assertEquals(run("// a\nb", 0, 6, toggleBlock), "// a\n// b");
});

Deno.test("block toggle wraps once and unwraps", () => {
  const on = run("const a = 1", 6, 7, toggleBlock);
  assertEquals(on, "const /* a */ = 1");
  assertEquals(run(on, 9, 9, toggleBlock), "const a = 1");
});

Deno.test("JSX children use {/* */}", () => {
  const on = run("const x = (\n  <div>\n    <b />\n  </div>\n);", 22, 22, toggleComment);
  assertEquals(on.includes("{/* <b /> */}"), true);
});

const APP = `const x = (
  <div>
    <Card
      size="1" /* s */
      onClick={() => {
        // go
        run();
      }}
    >
      hi {name}
    </Card>
    {on && <b />}
    {/* <i /> */}
  </div>
);`;

const at = (text: string) => APP.indexOf(text);
const both = (from: number, to: number, cmd = toggleComment) => {
  const on = run(APP, from, to, cmd);
  return { on, off: run(on, from, from === to ? to : to + on.length - APP.length, cmd) };
};

Deno.test("a whole component is commented line by line with {/* */} and comes back", () => {
  const { on, off } = both(at("<Card"), at("</Card>") + 7);
  assertEquals(
    on,
    APP.replace(
      /    <Card[^]*<\/Card>/,
      `    {/* <Card */}
      {/* size="1" /* s *\\/ */}
      {/* onClick={() => { */}
        {/* // go */}
        {/* run(); */}
      {/* }} */}
    {/* > */}
      {/* hi {name} */}
    {/* </Card> */}`,
    ),
  );
  assertEquals(off, APP);
});

Deno.test("closing tags, text and braces between JSX children use {/* */}", () => {
  for (const line of ["</Card>", "hi {name}", "{on && <b />}", "</div>"]) {
    // Both with the cursor at the line's text and in its indentation.
    for (const pos of [at(line), at(line) - 1]) assertEquals(run(APP, pos, pos, toggleComment), APP.replace(line, `{/* ${line} */}`));
  }
});

Deno.test("attributes, code and a component outside JSX keep //", () => {
  for (const line of ['size="1"', "run();", "<div>"]) {
    const { on, off } = both(at(line), at(line));
    assertEquals(on, APP.replace(line, `// ${line}`));
    assertEquals(off, APP);
  }
});

Deno.test("uncommenting removes the braces from anywhere in the comment", () => {
  const start = at("{/* <i");
  for (let pos = start - 2; pos <= start + 13; pos++) {
    assertEquals(run(APP, pos, pos, toggleComment), APP.replace("{/* <i /> */}", "<i />"), `at ${pos - start}`);
  }
  const block = "const x = <div>\n  {/* <a>\n    b\n  </a> */}\n</div>;";
  for (const pos of [block.indexOf("{"), block.indexOf("<a>"), block.indexOf("b\n")]) {
    assertEquals(run(block, pos, pos, toggleComment), "const x = <div>\n  <a>\n    b\n  </a>\n</div>;");
  }
});

Deno.test("lines left with // between JSX children are uncommented", () => {
  assertEquals(run("const x = <div>\n  // <b />\n</div>;", 22, 22, toggleComment), "const x = <div>\n  <b />\n</div>;");
});

Deno.test("commenting a component line by line keeps using {/* */}", () => {
  let doc = "const x = <div>\n  <p>\n    a\n  </p>\n</div>;";
  for (const line of ["<p>", "a\n", "</p>"]) doc = run(doc, doc.indexOf(line), doc.indexOf(line), toggleComment);
  assertEquals(doc, "const x = <div>\n  {/* <p> */}\n    {/* a */}\n  {/* </p> */}\n</div>;");
});

Deno.test("block toggle in JSX", () => {
  const child = both(at("<Card"), at("<Card"), toggleBlock);
  assertEquals(child.on, APP.replace("<Card", "{/* <Card */}"));
  assertEquals(run(APP, at("{on"), at("{on") + 13, toggleBlock), APP.replace("{on && <b />}", "{/* {on && <b />} */}"));
  assertEquals(run(APP, at("size"), at("size") + 8, toggleBlock), APP.replace('size="1"', '/* size="1" */'));
});

Deno.test("plain .js files know JSX", async () => {
  const doc = "const x = <div>\n  <b />\n</div>;";
  let state = EditorState.create({ doc, selection: { anchor: 18 }, extensions: [(await languageFor("App.js"))!] });
  toggleComment({ get state() { return state; }, dispatch: (t: any) => (state = state.update(t).state) } as any);
  assertEquals(state.doc.toString(), "const x = <div>\n  {/* <b /> */}\n</div>;");
});
