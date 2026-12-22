import { bundled } from "./bundled.ts";
import { readIcls } from "./icls.ts";
import { mergeSchemes, readFiles, validName, writeFiles } from "./merge.ts";
import { all, baseProblem, copyText, css, EXTRAS, freeId, isColor, KINDS, luminance, overlay, parseScheme, PART_OF, PLACES, resolve, rgb, variables } from "./scheme.ts";
import { syntaxSpecs } from "../editor/syntax.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const ok = (value: unknown, why: string) => {
  if (!value) throw new Error(why);
};

/** The variables of a theme in tokens.css, over those of Darcula. */
async function tokens(theme: string) {
  const text = await Deno.readTextFile(new URL("../tokens.css", import.meta.url));
  const out: Record<string, string> = {};
  for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.includes('"darcula"') && !selector.includes(`"${theme}"`)) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[name] = value;
  }
  return out;
}

Deno.test("the themes' schemes are the colors of tokens.css", async () => {
  for (const theme of ["darcula", "dark", "light"]) {
    const real = await tokens(theme);
    const ours = variables(resolve(theme, bundled)!);
    const same = Object.keys(ours).filter((name) =>
      /^--(syn-|caret|selection|match|brace-|island|editor-)/.test(name) && name !== "--syn-code-bg");
    ok(same.length > 25, "too few names compared");
    for (const name of same) ok(ours[name] === real[name], `${theme} ${name}: ${ours[name]} is not ${real[name]}`);
  }
});

Deno.test("every bundled scheme is whole and readable", () => {
  for (const id of Object.keys(bundled)) {
    const { editor, tokens } = resolve(id, bundled)!;
    equal(baseProblem(id, bundled), undefined);
    for (const place of PLACES) ok(isColor(editor[place]), `${id} ${place}`);
    const ratio = (color: string) => {
      const [a, b] = [luminance(color), luminance(editor.background)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    };
    ok(ratio(editor.text) >= 4, `${id} text ${ratio(editor.text)}`);
    // Solarized's comments are this faint on purpose.
    for (const kind of KINDS) ok(isColor(tokens[kind].color) && ratio(tokens[kind].color) >= 2, `${id} ${kind} ${ratio(tokens[kind].color)}`);
  }
});

Deno.test("every kind the editor's rules use is one a scheme can change", () => {
  const dashed = (names: readonly string[]) => names.map((k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
  const known = [...dashed(KINDS), "editor-text"];
  for (const file of ["a.ts", "a.css", "a.json", "a.http", "a.html", "a.md", "a.rs", "a.php", "a.toml", "a.yaml", "a.sh"]) {
    for (const { kind, extra } of syntaxSpecs(file)) ok((!kind || known.includes(kind)) && (!extra || extra.split(" ").every((it) => dashed(EXTRAS).includes(it))), `${file}: ${kind} ${extra}`);
  }
});

Deno.test("mistakes are reported with their line and the rest applies", () => {
  const { scheme, problems } = parseScheme(`{
  // mine
  "name": "Mine",
  "base": "nord",
  "editor": { "background": "red", "text": "#fff" },
  "tokens": {
    "keyword": "#112233",
    "keywrod": "#112233",
    "comment": { "color": "url(x)", "italic": true, "bold": 1 }
  },
  "extra": 1
}`, "mine");
  equal(scheme, { name: "Mine", editor: { text: "#fff" }, tokens: { keyword: { color: "#112233" }, comment: { italic: true } }, base: "nord" });
  equal(problems.map((p) => p.line), [5, 8, 9, 9, 11]);
});

Deno.test("half a file still gives what can be read", () => {
  const { scheme, problems } = parseScheme(`{ "tokens": { "string": "#445566", `, "x");
  equal(scheme.tokens, { string: { color: "#445566" } });
  equal(problems.length, 1);
  equal(parseScheme("[]", "x").problems.length, 1);
  equal(parseScheme("{}", "nord").problems.length, 1);
});

Deno.test("a scheme takes what it lacks from its base, also another file", () => {
  const file = (id: string, text: string) => parseScheme(text, id);
  const schemes = all([
    file("a", `{ "base": "b", "tokens": { "keyword": { "bold": true } } }`),
    file("b", `{ "base": "github-light", "tokens": { "string": "#123456" } }`),
    file("loop", `{ "base": "pool" }`),
    file("pool", `{ "base": "loop" }`),
    file("lost", `{ "base": "gone" }`),
  ]);
  const a = resolve("a", schemes)!;
  equal([a.tokens.keyword, a.tokens.string.color, a.editor.background], [{ color: "#d73a49", bold: true }, "#123456", "#ffffff"]);
  ok(baseProblem("loop", schemes)?.includes("circle"), "circle");
  ok(baseProblem("lost", schemes)?.includes("gone"), "gone");
  for (const id of ["loop", "lost"]) equal(resolve(id, schemes)!.editor.background, "#2b2b2b");
  equal(resolve("nothing", schemes), undefined);
  equal(resolve("constructor", schemes), undefined);
});

Deno.test("only schemes with a bold or italic of their own add such rules", () => {
  ok(!css(resolve("nord", { ...bundled, nord: { ...bundled.nord, tokens: { ...bundled.nord.tokens, doc: { color: "#616e88" } } } })!).includes("important"), "colors only");
  const text = css(resolve("dracula", bundled)!);
  ok(/\.syn-type,[^{]*\{\n  font-weight: normal !important;\n  font-style: italic/.test(text), "type is italic");
  ok(/\.syn-doc \{\n[^}]*font-style: normal/.test(text), "doc is not");
});

Deno.test("the active line looks the same and lets the selection through", () => {
  for (const [color, background] of [["#323232", "#2b2b2b"], ["#f0f3f9", "#ffffff"], ["#eee8d5", "#fdf6e3"], ["#073642", "#002b36"], ["#000000", "#ffffff"]]) {
    const over = overlay(color, background);
    const alpha = parseInt(over.slice(7), 16) / 255;
    const seen = rgb(over).map((v, i) => v * alpha + rgb(background)[i] * (1 - alpha));
    ok(seen.every((v, i) => Math.abs(v - rgb(color)[i]) <= 1.5), `${color} on ${background} is ${over}, seen as ${seen}`);
  }
  ok(parseInt(overlay("#323232", "#2b2b2b").slice(7), 16) < 20, "faint");
  equal(overlay("#222222", "#222222"), "#00000000");
  equal(overlay("#44475a75", "#282a36"), "#44475a75");
});

Deno.test("a copy reads back as the same scheme", () => {
  for (const id of Object.keys(bundled)) {
    const whole = resolve(id, bundled)!;
    const copy = parseScheme(copyText("My copy", id, whole), "copy");
    equal(copy.problems, []);
    equal(css(resolve("copy", all([copy]))!), css(whole));
  }
  equal(freeId("Nord", []), "Nord 2");
  equal(freeId("a/../b:c", ["a b c"]), "a b c 2");
  ok(validName(`${freeId("  ...  ", [])}.json`), "a name is always valid");
  ok(validName(`${freeId("-x", [])}.json`), "also from a dash");
});

const ICLS = `<?xml version="1.0"?>
<scheme name="_@user_Tom &amp; Co" version="142" parent_scheme="Darcula">
  <metaInfo><property name="ide">WebStorm</property></metaInfo>
  <colors>
    <option name="CARET_ROW_COLOR" value="1f" />
    <option name="SELECTION_BACKGROUND" value="" />
    <option name="CARET_COLOR" value="ffffff"/>
  </colors>
  <attributes>
    <option name="TEXT"><value><option name="FOREGROUND" value="d0d0d0"/><option name="BACKGROUND" value="101010"/></value></option>
    <!-- <option name="DEFAULT_STRING"><value><option name="FOREGROUND" value="bad"/></value></option> -->
    <option name="DEFAULT_KEYWORD">
      <value>
        <option name="FOREGROUND" value="cc7832" />
        <option name="FONT_TYPE" value="1" />
      </value>
    </option>
    <option name="DEFAULT_STRING"><value><option name="FOREGROUND" value="800" /></value></option>
    <option name="DEFAULT_NUMBER" baseAttributes="DEFAULT_STRING" />
    <option name="DEFAULT_LINE_COMMENT"><value><option name="FOREGROUND" value="777777"/><option name="FONT_TYPE" value="2"/></value></option>
    <option name="DEFAULT_COMMA"><value /></option>
    <option name="JAVA_COMMA"><value><option name="FOREGROUND" value="aabbcc"/></value></option>
  </attributes>
</scheme>`;

Deno.test("imports the main colors of an IntelliJ scheme", () => {
  const { name, base, editor, tokens } = readIcls(ICLS);
  equal([name, base], ["Tom & Co", "darcula"]);
  equal(editor, { background: "#101010", text: "#d0d0d0", cursor: "#ffffff", activeLine: "#00001f" });
  equal(tokens.keyword, { color: "#cc7832", bold: true, italic: false });
  equal([tokens.string?.color, tokens.number?.color, tokens.punctuation?.color], ["#000800", "#000800", "#aabbcc"]);
  equal(tokens.comment?.italic, true);
  equal(tokens.tag, undefined);
  equal(parseScheme(JSON.stringify({ name, base, editor, tokens }), "x").problems, []);
  equal(readIcls(ICLS.replace("101010", "fafafa")).base, "light");
  for (const bad of ["", "<html></html>", "<scheme name='x'></scheme>"]) {
    let threw = false;
    try { readIcls(bad); } catch { threw = true; }
    ok(threw, `accepted ${bad}`);
  }
});

Deno.test("imports names, escapes and what each language has of its own", () => {
  const option = (name: string, color: string, font = "") =>
    `<option name="${name}"><value>${color && `<option name="FOREGROUND" value="${color}"/>`}${font && `<option name="FONT_TYPE" value="${font}"/>`}</value></option>`;
  const scheme = readIcls(`<scheme name="Mine"><attributes>${[
    option("TEXT", "a9b7c6"), option("DEFAULT_LOCAL_VARIABLE", "2f94c7"), option("DEFAULT_PARAMETER", "2f94c8"), option("DEFAULT_CLASS_REFERENCE", "1f88f3"),
    option("DEFAULT_CONSTANT", "78d7fb", "2"), option("DEFAULT_FUNCTION_CALL", "ffcb33"), option("DEFAULT_VALID_STRING_ESCAPE", "cc7832"),
    option("DEFAULT_INSTANCE_FIELD", "78d7fb"), option("JS.INSTANCE_MEMBER_VARIABLE", "78d7fb"), option("JS.REGEXP", "4dbf36"),
    option("PHP_VAR", "9876aa"), option("JSON.PROPERTY_KEY", "66ff34"), option("HTML_ATTRIBUTE_VALUE", "4bc134"), option("CSS.PROPERTY_VALUE", "a9b7c6"),
    `<option name="MATCHED_BRACE_ATTRIBUTES"><value><option name="BACKGROUND" value="3b514d"/></value></option>`,
  ].join("")}</attributes></scheme>`);
  const { tokens, languages, editor } = scheme;
  equal([tokens.variable, tokens.parameter?.color, tokens.className?.color], [{ color: "#2f94c7", bold: false, italic: false }, "#2f94c8", "#1f88f3"]);
  equal([tokens.constant?.italic, tokens.call?.color, tokens.escape?.color, tokens.regexp?.color], [true, "#ffcb33", "#cc7832", "#4dbf36"]);
  equal(tokens.value?.color, "#4bc134");
  equal([languages?.php?.variable?.color, languages?.json?.property?.color, languages?.css?.value?.color], ["#9876aa", "#66ff34", "#a9b7c6"]);
  // The same as in general is not written again.
  equal(languages?.js, undefined);
  equal(editor.bracketText, "#a9b7c6");
  const read = parseScheme(JSON.stringify(scheme), "mine");
  equal([read.problems, read.scheme], [[], { name: "Mine", editor, tokens, base: "darcula", languages }]);
  const whole = resolve("mine", all([read]))!;
  const sheet = css(whole);
  ok(sheet.includes("span.syn-variable {\n  color: #2f94c7;"), "variables");
  ok(/\.cm-ts-parameter \* \{\n  color: #2f94c8 !important/.test(sheet), "what the type service says");
  ok(sheet.includes(`:where(.cm-editor[data-language="php"]) span.syn-variable {\n  color: #9876aa;`), "PHP");
  ok(/\[data-language="json"\] \{\n  --syn-property: #66ff34;/.test(sheet), "JSON");
  ok(sheet.includes("--regex-text: #4dbf36"), "regular expressions");
  const copy = parseScheme(copyText("Copy", "mine", whole), "copy");
  equal([copy.problems, css(resolve("copy", all([copy, read]))!)], [[], sheet]);
});

Deno.test("a language's mistakes are reported, and schemes without finer kinds add no rules for them", () => {
  const { scheme, problems } = parseScheme(`{ "languages": { "php": { "variable": "#123456", "x": "#123456" }, "cobol": {}, "css": 1 } }`, "x");
  equal([scheme.languages, problems.length], [{ php: { variable: { color: "#123456" } } }, 3]);
  for (const id of Object.keys(bundled).filter((it) => it !== "cout")) {
    const sheet = css(resolve(id, bundled)!);
    ok(!EXTRAS.some((kind) => sheet.includes(`syn-${kind}`)) && !sheet.includes("data-language"), id);
  }
});

Deno.test("each finer kind comes after the ones it is part of, as the last rule wins", () => {
  const order: string[] = [...KINDS, ...EXTRAS];
  for (const [part, whole] of Object.entries(PART_OF)) ok(order.indexOf(whole) < order.indexOf(part), `${part} before ${whole}`);
});

/** The color and underline that the rules give a name with these classes, by the order of the sheet. */
function shown(sheet: string, language: string, classes: string[]) {
  const out: Record<string, string> = {};
  for (const [, selector, body] of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const only = /data-language="(\w+)"/.exec(selector)?.[1];
    if ((only && only !== language) || !classes.some((it) => new RegExp(`\\.${it}(,|\\s*$)`).test(selector))) continue;
    for (const [, name, value] of body.matchAll(/([\w-]+): ([^;]+) !important;/g)) out[name] = value;
  }
  return [out.color, out["text-decoration"] ?? "none"];
}

Deno.test("a name takes the narrowest kind the scheme has, first the language's", () => {
  const read = parseScheme(`{ "tokens": {
    "className": "#000001", "interface": "#000002", "variable": { "color": "#000003", "underline": true }, "parameter": "#000004"
  }, "languages": { "php": { "className": "#000005" }, "rust": { "interface": "#000006" } } }`, "x");
  equal(read.problems, []);
  const sheet = css(resolve("x", all([read]))!);
  equal(shown(sheet, "js", ["cm-ts-className", "cm-ts-enum"]), ["#000001", "none"]);
  equal(shown(sheet, "js", ["cm-ts-className", "cm-ts-interface"]), ["#000002", "none"]);
  equal(shown(sheet, "rust", ["cm-role-className", "cm-role-interface", "cm-role-trait"]), ["#000006", "none"]);
  equal(shown(sheet, "php", ["cm-role-className"]), ["#000005", "none"]);
  // More precise than the language's own color for classes.
  equal(shown(sheet, "php", ["cm-role-className", "cm-role-interface"]), ["#000002", "none"]);
  equal(shown(sheet, "js", ["cm-ts-variable", "cm-ts-reassignedVariable"]), ["#000003", "underline"]);
  equal(shown(sheet, "rust", ["cm-role-function", "cm-role-call"]), ["var(--syn-function)", "none"]);
  // Taken by the grammar for a constant, which PHP has in italic.
  const cout = css(resolve("cout", bundled)!);
  ok(cout.lastIndexOf('[data-language="php"] .cm-role-enumMember') > cout.lastIndexOf('[data-language="php"] .syn-constant'), "names over the grammar");
  // Schemes that do not tell names apart leave them to the grammar.
  for (const id of Object.keys(bundled).filter((it) => it !== "cout")) ok(!css(resolve(id, bundled)!).includes("cm-role"), id);
  equal(parseScheme(`{ "tokens": { "enum": { "underline": 1 } } }`, "x").problems.length, 1);
});

Deno.test("imports what each name is, and underlines", () => {
  const option = (name: string, color: string, more = "") =>
    `<option name="${name}"><value><option name="FOREGROUND" value="${color}"/>${more}</value></option>`;
  const line = (type: number) => `<option name="EFFECT_COLOR" value="909090"/><option name="EFFECT_TYPE" value="${type}"/>`;
  const { tokens, languages } = readIcls(`<scheme name="x"><attributes>${[
    option("INTERFACE_NAME_ATTRIBUTES", "527d5d"), option("ENUM_NAME_ATTRIBUTES", "ff80ff"), option("DEFAULT_STATIC_FIELD", "78d7fb", `<option name="FONT_TYPE" value="2"/>`),
    option("KOTLIN_TRAIT", "527d5e"), option("DEFAULT_REASSIGNED_LOCAL_VARIABLE", "2f94c7", line(1)), option("DEFAULT_CLASS_NAME", "1f88f3"),
    option("DEFAULT_LOCAL_VARIABLE", "2f94c7", line(2)), option("DEFAULT_IDENTIFIER", "629bc4"), option("org.rust.IDENTIFIER", "111111"),
    // With no color of its own the line is not drawn.
    option("DEFAULT_PARAMETER", "2f94c8", `<option name="EFFECT_TYPE" value="1"/>`), option("org.rust.MUT_BINDING", "2f94c7"),
    `<option name="org.rust.TRAIT" baseAttributes="DEFAULT_CLASS_NAME"/>`,
  ].join("")}</attributes></scheme>`);
  equal([tokens.interface?.color, tokens.enum?.color, tokens.staticField, tokens.trait?.color], ["#527d5d", "#ff80ff", { color: "#78d7fb", bold: false, italic: true }, "#527d5e"]);
  equal([tokens.reassignedVariable?.underline, tokens.variable?.underline, tokens.parameter?.underline], [true, undefined, undefined]);
  // A name of old versions that the IDE no longer reads.
  equal([languages?.rust?.variable?.color, languages?.rust?.trait?.color, languages?.rust?.enum?.color], ["#629bc4", "#1f88f3", "#1f88f3"]);
  equal(languages?.rust?.reassignedVariable?.underline, false);
});

Deno.test("Cout's theme colors PHP apart, and lists under its name", () => {
  const whole = resolve("cout", bundled)!;
  equal([whole.name, whole.tokens.variable?.color, whole.languages.php?.variable?.color], ["Cout's theme", "#2f94c7", "#9876aa"]);
  // Attributes are bold, but not the properties of CSS.
  equal([whole.tokens.attribute.bold, whole.languages.css?.attribute?.bold], [true, false]);
  ok(css(whole).includes('data-language="php"'), "PHP");
});

const fetched = (local: string | null, base: string | null, theirs: string | null, more = {}) =>
  ({ local, base, theirs, head: "h", first: false, ourChanges: [], theirChanges: [], ...more });
const merged = (it: Parameters<typeof mergeSchemes>[0]) => {
  const result = mergeSchemes(it);
  return result.kind === "broken" ? "broken" : result.text && readFiles(result.text);
};

Deno.test("schemes of two computers come together", () => {
  const [A, B] = [writeFiles({ "a.json": "1" }), writeFiles({ "b.json": "2" })];
  equal(merged(fetched(null, null, null)), null);
  equal(merged(fetched(A, null, null)), { "a.json": "1" });
  // The repository had settings only until now.
  equal(merged(fetched(A, null, B)), { "a.json": "1", "b.json": "2" });
  equal(merged(fetched(A, null, writeFiles({ "a.json": "9" }), { first: true })), { "a 2.json": "1", "a.json": "9" });
  // Deleted there, then deleted here.
  equal(merged(fetched(A, A, "{}\n")), {});
  equal(merged(fetched("{}\n", A, A)), {});
  const times = { ourChanges: [{ time: 5, before: A, after: writeFiles({ "a.json": "5" }) }], theirChanges: [{ time: 4, before: A, after: writeFiles({ "a.json": "4" }) }] };
  equal(merged(fetched(writeFiles({ "a.json": "5" }), A, writeFiles({ "a.json": "4" }), times)), { "a.json": "5" });
  equal(merged(fetched(A, A, "[]")), "broken");
  equal(readFiles(`{"../x.json": "1", "ok.json": "1", "n.json": 3}`), { "ok.json": "1" });
});
