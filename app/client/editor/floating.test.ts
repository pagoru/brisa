/** Which statements count as floating promises, and when `await` is offered. */
import ts from "typescript";
import { floating } from "../../core/types/floating.ts";

const LIB = `interface Promise<T> { then(a?: (v: T) => unknown, b?: (e: unknown) => unknown): Promise<unknown>; catch(f: (e: unknown) => unknown): Promise<T>; finally(f: () => void): Promise<T>; }
interface Array<T> {} interface Boolean {} interface Function {} interface IArguments {} interface Number {} interface Object {} interface RegExp {} interface String {}
declare var Promise: { all(v: unknown[]): Promise<unknown[]> };`;

function check(code: string, topLevel = false, name = "/a.ts") {
  const files: Record<string, string> = { [name]: code, "/lib.d.ts": LIB };
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ noLib: true, target: ts.ScriptTarget.ES2022, allowJs: true }),
    getScriptFileNames: () => Object.keys(files),
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f],
  });
  return floating(service, name, topLevel).map((p) => `${code.slice(p.from, p.to)}${p.canAwait ? "+" : ""}`);
}

const same = (got: string[], want: string[]) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`expected ${want} but got ${got}`);
};

const head = `declare function load(): Promise<number>; declare function plain(): number; declare const maybe: Promise<number> | undefined; declare const any: any;\n`;

Deno.test("an ignored call warns, inside async functions with await offered", () => {
  same(check(`${head}async function f() { load(); }\nfunction g() { load(); }`), ["load()+", "load()"]);
});

Deno.test("await, void, return, assignment and arguments do not warn", () => {
  same(check(`${head}async function f() { await load(); void load(); const p = load(); await Promise.all([load()]); return load(); }`), []);
});

Deno.test("catch and then with two arguments handle it; then with one and finally do not", () => {
  same(check(`${head}async function f() { load().catch(() => 1); load().then(() => 1, () => 2); load().then(() => 1); load().finally(() => {}); }`), [
    "load().then(() => 1)+",
    "load().finally(() => {})+",
  ]);
});

Deno.test("plain values, any and parenthesized calls", () => {
  same(check(`${head}plain(); any(); (load());`), ["(load())"].map(() => "load()"));
});

Deno.test("top-level await only in modules or when told", () => {
  same(check(`${head}load();`), ["load()"]);
  same(check(`${head}load();`, true), ["load()+"]);
  same(check(`${head}export {};\nload();`), ["load()+"]);
});

Deno.test("arrow functions and class static blocks", () => {
  same(check(`${head}const a = async () => { load(); }; const b = () => { load(); }; class C { static { load(); } }`), ["load()+", "load()", "load()"]);
});

Deno.test("await on a value that is no Promise warns", () => {
  same(check(`${head}async function f() { await plain(); await load(); await any; await maybe; await 1; }`), ["await plain()", "await 1"]);
});

Deno.test("JavaScript files are checked too", () => {
  same(check(`async function f() { return 1; }\nasync function g() { f(); await 1; }`, false, "/a.js"), ["f()+", "await 1"]);
});
