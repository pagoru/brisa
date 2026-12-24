/**
 * Turns the files of a plugin into one JavaScript module. Types and JSX go; what the plugin imports from
 * Brisa (`react`, `@brisa/api`, `@codemirror/*`) comes from the copies that Brisa runs, by name.
 * The lines of a file stay where they are, so an error can say the line of the source.
 */
import { transform } from "sucrase";

export type Source = { path: string; /** The line of the module before its first one. */ from: number; lines: number };
export type Bundle = { code: string; sources: Source[] };

export type CompileError = Error & { path: string; line?: number; column?: number };
const wrong = (path: string, message: string, line?: number, column?: number): CompileError =>
  Object.assign(new Error(`${path}${line ? `:${line}:${column}` : ""} ${message}`), { path, line, column });

const ENDINGS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", "/index.ts", "/index.tsx", "/index.js"];

/** Where an import leads: `./x` from the file that has it. */
export function resolve(files: Record<string, string>, from: string, to: string): string | undefined {
  const parts = from.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part !== "." && part) parts.push(part);
  }
  const base = parts.join("/");
  return ENDINGS.map((ending) => base + ending).find((path) => files[path] !== undefined);
}

const count = (text: string) => text.split("\n").length;

function toJs(path: string, text: string, raw = false): string {
  if (/\.json$/.test(path)) {
    try {
      return `module.exports = ${JSON.stringify(JSON.parse(text))};`;
    } catch (e) {
      throw wrong(path, (e as Error).message);
    }
  }
  if (/\.css$/.test(path)) return `module.exports = require.css(${JSON.stringify(text)});`;
  if (/\.(svg|md)$/.test(path) || raw) return `exports.__esModule = true; exports.default = ${JSON.stringify(text)};`;
  try {
    const { code } = transform(text, {
      transforms: [...(/\.tsx?$/.test(path) ? ["typescript" as const] : []), ...(/x$/.test(path) || /\.m?js$/.test(path) ? ["jsx" as const] : []), "imports"],
      jsxRuntime: "automatic",
      production: true,
      disableESTransforms: true,
      filePath: path,
    });
    return code;
  } catch (e) {
    const { message, loc } = e as Error & { loc?: { line: number; column: number } };
    const said = message.replace(/^Error transforming [^:]*: /, "").replace(/^SyntaxError: /, "").replace(/ \(\d+:\d+\)$/, "");
    throw wrong(path, said, loc?.line, loc?.column);
  }
}

/** What a file asks for, by the names it uses. */
const asksFor = (js: string) => [...js.matchAll(/\brequire\(\s*(['"])([^'"\n]+)\1\s*\)/g)].map(([, , name]) => name);

/** Every file that `main` leads to, as one module. `given` are the names that Brisa has. */
export function bundle(files: Record<string, string>, main: string, given: (name: string) => boolean): Bundle {
  const start = resolve(files, "plugin.json", main);
  if (start === undefined) throw wrong("plugin.json", `${main} is not there`);
  const made = new Map<string, { js: string; leads: Record<string, string> }>();
  const add = (path: string) => {
    if (made.has(path)) return;
    const [file, raw] = path.split("?");
    const it = { js: toJs(file, files[file], raw === "raw"), leads: {} as Record<string, string> };
    made.set(path, it);
    if (raw || /\.(json|css|svg|md)$/.test(path)) return;
    for (const name of asksFor(it.js)) {
      if (given(name)) continue;
      const lineOf = () => files[path].split("\n").findIndex((line) => line.includes(name)) + 1 || undefined;
      if (!name.startsWith(".")) throw wrong(path, `“${name}” is no package of Brisa. Put its code in the plugin's folder and import it with ./`, lineOf(), 1);
      // `./page.js?raw` is the text of the file.
      const [plain, how] = name.split("?");
      const found = resolve(files, path, plain), to = found && how === "raw" ? `${found}?raw` : found;
      if (to === undefined) throw wrong(path, `${name} is not there`, lineOf(), 1);
      it.leads[name] = to;
      add(to);
    }
  };
  add(start);

  let code = 'const files = {};\n';
  const sources: Source[] = [];
  for (const [path, { js }] of made) {
    code += `files[${JSON.stringify(path)}] = function (require, exports, module) {\n`;
    sources.push({ path, from: count(code) - 1, lines: count(js) });
    code += `${js}\n};\n`;
  }
  const leads = Object.fromEntries([...made].map(([path, it]) => [path, it.leads]));
  code += `export default { main: ${JSON.stringify(start)}, files, leads: ${JSON.stringify(leads)} };\n`;
  return { code, sources };
}

export type Linked = { main: string; files: Record<string, (require: unknown, exports: unknown, module: { exports: unknown }) => void>; leads: Record<string, Record<string, string>> };

/** Runs a module made by `bundle`. Gives what its main file exports, and the CSS that it brought. */
export function link({ main, files, leads }: Linked, given: (name: string) => unknown): { exports: Record<string, unknown>; css: string[] } {
  const done = new Map<string, { exports: unknown }>(), css: string[] = [];
  const load = (path: string): unknown => {
    const ready = done.get(path);
    if (ready) return ready.exports;
    const module = { exports: {} as unknown };
    done.set(path, module);
    const require = Object.assign((name: string) => (Object.hasOwn(leads[path], name) ? load(leads[path][name]) : given(name)), {
      css: (text: string) => (css.push(text), {}),
    });
    files[path](require, module.exports, module);
    return module.exports;
  };
  return { exports: load(main) as Record<string, unknown>, css };
}

/** `src/main.tsx:12:5` for a line of the module, or undefined for one of Brisa. */
export function placeOf(sources: Source[], line: number, column: number): string | undefined {
  const it = sources.find(({ from, lines }) => line > from && line <= from + lines);
  return it && `${it.path}:${line - it.from}:${column}`;
}

/** What an error says, with the place in the plugin's own code where it happened. */
export function whereFailed(error: unknown, url: string, sources: Source[]): string {
  if (!(error instanceof Error)) return String(error);
  const file = url.slice(url.lastIndexOf("/") + 1);
  for (const [, line, column] of (error.stack ?? "").matchAll(new RegExp(`${file.replace(/\./g, "\\.")}:(\\d+):(\\d+)`, "g"))) {
    const place = placeOf(sources, +line, +column);
    if (place) return `${error.message} (${place})`;
  }
  return error.message;
}
