/** `{{variables}}`, environment files, and turning a parsed request into one that can be sent. */
import { parse as parseJsonc } from "jsonc-parser";
import type { Parsed } from "./parse";

export type Part = { text: string } | { file: string };
export type Outgoing = { method: string; url: string; headers: [string, string][]; body: Part[]; redirect: boolean };

export const ENV_FILES = ["http-client.env.json", "http-client.private.env.json"];

export type Environments = Record<string, Record<string, string>>;

/**
 * Merges environment files, later ones winning. Values in `$shared` apply to every environment.
 * Throws for a file that is not an object of objects.
 */
export function mergeEnvironments(files: { path: string; text: string }[]): Environments {
  const all: Environments = {};
  for (const { path, text } of files) {
    const parsed = parseJsonc(text, [], { allowTrailingComma: true });
    if (typeof parsed !== "object" || !parsed) throw new Error(`${path} is not a JSON object`);
    for (const [name, values] of Object.entries(parsed)) {
      if (typeof values !== "object" || !values) continue;
      const target = (all[name] ??= {});
      for (const [key, value] of Object.entries(values)) {
        target[key] = typeof value === "string" ? value : JSON.stringify(value);
      }
    }
  }
  return all;
}

export const environmentNames = (all: Environments) => Object.keys(all).filter((name) => name !== "$shared");

export const environment = (all: Environments, name: string) => ({ ...all.$shared, ...all[name] });

const uuid = () => crypto.randomUUID();
const between = (from: number, to: number) => String(from + Math.floor(Math.random() * (to - from)));

function dynamic(name: string): string | undefined {
  if (name === "$uuid" || name === "$random.uuid" || name === "$guid") return uuid();
  if (name === "$timestamp") return String(Math.floor(Date.now() / 1000));
  if (name === "$isoTimestamp" || name === "$datetime iso8601") return new Date().toISOString();
  if (name === "$randomInt") return between(0, 1000);
  const range = /^\$(?:randomInt\s+|random\.integer\(\s*)(-?\d+)[\s,]+(-?\d+)\s*\)?$/.exec(name);
  if (range) return between(Number(range[1]), Number(range[2]));
}

const PLACEHOLDER = /\{\{\s*(.+?)\s*\}\}/g;

export type Lookup = (name: string) => string | undefined;

/** Fills placeholders. A value may hold more of them. Unknown names are collected in `missing`. */
export function fill(text: string, lookup: Lookup, missing: Set<string>, depth = 0): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = name.startsWith("$") ? dynamic(name) : lookup(name);
    if (value === undefined || depth > 5) {
      missing.add(name);
      return whole;
    }
    return fill(value, lookup, missing, depth + 1);
  });
}

/** `{{login.response.body.$.token}}` and `{{login.response.headers.X-Id}}`. */
export const REFERENCE = /^([\w-]+)\.response\.(body|headers)\.(.+)$/;

export type Previous = { headers: [string, string][]; body: string };

export function fromResponse(previous: Previous, part: string, path: string): string | undefined {
  if (part === "headers") return previous.headers.find(([name]) => name.toLowerCase() === path.toLowerCase())?.[1];
  if (path === "*") return previous.body;
  let value: unknown;
  try {
    value = JSON.parse(previous.body);
  } catch {
    return;
  }
  const steps = path.replace(/^\$\.?/, "").replace(/\[(?:'([^']*)'|"([^"]*)"|(\d+))\]/g, (_, a, b, c) => `.${a ?? b ?? c}`);
  for (const step of steps.split(".").filter(Boolean)) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, step)) return;
    value = (value as Record<string, unknown>)[step];
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Every `{{name}}` of a request, so referenced responses can be fetched before filling. */
export const placeholders = (texts: string[]) => texts.flatMap((t) => [...t.matchAll(PLACEHOLDER)].map((m) => m[1]));

/** A path written in the file, from the file's folder. */
export const resolvePath = (folder: string, path: string) => (/^(\/|[A-Za-z]:[\\/])/.test(path) ? path : `${folder}/${path}`);

const FILE_LINE = /^<(@?)\s+(.+?)\s*$/;

/** Body files that take variables (`<@ file`), which have to be read before building. */
export const templateFiles = (request: Parsed) =>
  request.body.flatMap((line) => {
    const found = FILE_LINE.exec(line);
    return found?.[1] ? [found[2]] : [];
  });

/**
 * The request as it will be sent. `files` holds the text of the `<@` body files.
 * Throws when a variable has no value.
 */
export function build(request: Parsed, lookup: Lookup, folder: string, files: Record<string, string> = {}): Outgoing {
  const missing = new Set<string>();
  const put = (text: string) => fill(text, lookup, missing);
  const headers = request.headers.map(([name, value]): [string, string] => [name, basic(name, put(value))]);
  const header = (wanted: string) => headers.find(([name]) => name.toLowerCase() === wanted)?.[1] ?? "";

  let url = put(request.url);
  if (url.startsWith("/") && header("host")) url = header("host") + url;
  if (!/^[a-z][\w+.-]*:\/\//i.test(url)) url = `http://${url}`;

  const type = header("content-type").toLowerCase();
  const form = type.startsWith("application/x-www-form-urlencoded");
  const newline = type.startsWith("multipart/") ? "\r\n" : "\n";
  const body: Part[] = [];
  let text = "";
  request.body.forEach((line, i) => {
    // A form may be written one `&field` per line.
    if (i > 0 && !form) text += newline;
    const found = FILE_LINE.exec(line);
    if (!found) text += put(form ? line.trim() : line);
    else if (found[1]) text += put(files[found[2]] ?? "");
    else {
      if (text) body.push({ text });
      text = "";
      body.push({ file: resolvePath(folder, put(found[2])) });
    }
  });
  // The closing boundary of a multipart body ends its line.
  if (newline === "\r\n" && request.body.length) text += newline;
  if (text) body.push({ text });

  if (missing.size) throw new Error(`No value for ${[...missing].map((name) => `{{${name}}}`).join(", ")}`);
  return { method: request.method, url, headers, body, redirect: !request.noRedirect };
}

/** `Basic user password` and `Basic user:password` are encoded; an encoded value is left alone. */
function basic(name: string, value: string) {
  if (name.toLowerCase() !== "authorization") return value;
  const found = /^Basic\s+([^\s:]+)(?:\s*:\s*|\s+)(.+)$/i.exec(value);
  if (!found) return value;
  const bytes = new TextEncoder().encode(`${found[1]}:${found[2]}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export function curl({ method, url, headers, body, redirect }: Outgoing) {
  const lines = [`curl ${redirect ? "-L " : ""}-X ${method} ${quote(url)}`];
  for (const [name, value] of headers) lines.push(`-H ${quote(`${name}: ${value}`)}`);
  if (body.length === 1 && "file" in body[0]) lines.push(`--data-binary ${quote(`@${body[0].file}`)}`);
  else if (body.length) {
    lines.push(`--data-binary ${quote(body.map((p) => ("text" in p ? p.text : `<contents of ${p.file}>`)).join(""))}`);
  }
  return lines.join(" \\\n  ");
}
