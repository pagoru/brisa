/** Which `try` statements warn, and what the quick fix writes. */
import { javascript } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import ts from "typescript";
import { withoutCatch } from "../../core/types/tryCatch.ts";
import { addCatch } from "./tryCatch.ts";

const starts = (code: string, name = "/a.ts") =>
  withoutCatch(ts.createSourceFile(name, code, ts.ScriptTarget.ESNext)).map((p) => {
    if (code.slice(p.from, p.to) !== "try") throw new Error(`marked ${code.slice(p.from, p.to)}`);
    return p.from;
  });

const same = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`expected ${JSON.stringify(want)} but got ${JSON.stringify(got)}`);
};

function fix(code: string) {
  const state = EditorState.create({ doc: code, extensions: javascript({ typescript: true }) });
  const spec = addCatch(state, code.indexOf("try"));
  if (!spec) return null;
  const next = state.update(spec).state;
  return { text: next.doc.toString(), selected: next.sliceDoc(next.selection.main.from, next.selection.main.to) };
}

Deno.test("try with only finally warns, in TypeScript and JavaScript", () => {
  same(starts("try { a(); } finally { b(); }"), [0]);
  same(starts("try { a(); } /* x */ finally { b(); }", "/a.js"), [0]);
});

Deno.test("try with a catch does not warn", () => {
  same(starts("try { a(); } catch { b(); }\ntry { a(); } catch (e) { b(); } finally { c(); }"), []);
});

Deno.test("try with neither is left to the syntax error", () => {
  same(starts("try { a(); }"), []);
  same(starts("try { a(); }\n{ b(); }"), []);
});

Deno.test("nested ones are each checked", () => {
  same(starts("try { try { a(); } finally { b(); } } catch {}"), [6]);
  same(starts("const f = () => { try { a(); } finally { try { b(); } finally {} } };"), [18, 41]);
});

Deno.test("the fix keeps finally and the indentation, and selects the line to replace", () => {
  same(fix("function f() {\n  try {\n    a();\n  } finally {\n    b();\n  }\n}"), {
    text: "function f() {\n  try {\n    a();\n  } catch (error) {\n    throw error;\n  } finally {\n    b();\n  }\n}",
    selected: "throw error;",
  });
});

Deno.test("the fix goes to the outer try, not the one inside it", () => {
  same(fix("try { try { a(); } catch {} } finally {}")?.text, "try { try { a(); } catch {} } catch (error) {\n  throw error;\n} finally {}");
});

Deno.test("no fix where there is no try", () => same(fix("const a = 1; // try"), null));
