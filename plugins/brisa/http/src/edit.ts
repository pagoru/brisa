/** Changes one part of a request inside a `.http` file's text, whose lines end in `\n`. Every other line stays as it is. */
import { DIRECTIVE, type Parsed } from "@brisa/parts/http/parse";

export type Pair = { name: string; value: string; on: boolean };
type Header = Pair & { at: number };

const HEADER = /^(\s*(?:#|\/\/)\s*)?([!$%&'*+.^`|~\w-]+)\s*:\s*(.*)$/;
/** What ends a body: response handlers and saved responses, which the form leaves alone. */
const AFTER = /^>\s*\{%|^(>>!?|<>|>)\s+\S/;

/** Where each part of a request is, as line indexes from 0. */
export function places(text: string, r: Parsed) {
  const lines = text.split("\n");
  const url = r.line - 1;
  let head = url + 1;
  while (head < r.end && /^\s+[?&]/.test(lines[head])) head++;
  const headers: Header[] = [];
  let at = head;
  for (; at < r.end && lines[at].trim(); at++) {
    if (DIRECTIVE.test(lines[at])) continue;
    const found = HEADER.exec(lines[at]);
    if (found) headers.push({ at, on: !found[1], name: found[2], value: found[3] });
    else if (!/^\s*(#|\/\/)/.test(lines[at])) break;
  }
  const endOfHeaders = at;
  if (at < r.end && !lines[at].trim()) at++;
  let last = at;
  while (last < r.end && !AFTER.test(lines[last])) last++;
  while (last > at && !lines[last - 1].trim()) last--;
  return { lines, url, head, headers, endOfHeaders, body: at, bodyEnd: last };
}

const splice = (lines: string[], at: number, remove: number, ...add: string[]) => [...lines.slice(0, at), ...add, ...lines.slice(at + remove)].join("\n");

/** An address written over several lines stays that way. */
export function setTarget(text: string, r: Parsed, method: string, url: string) {
  const p = places(text, r);
  const added = p.head > p.url + 1 ? url.replace(/([?&])/g, "\n    $1").split("\n") : [url];
  return splice(p.lines, p.url, p.head - p.url, `${method} ${added[0]}`, ...added.slice(1));
}

const line = ({ name, value, on }: Pair) => `${on ? "" : "# "}${name}: ${value}`;

/** `index` past the last header adds one; no pair removes it. */
export function setHeader(text: string, r: Parsed, index: number, pair?: Pair) {
  const p = places(text, r);
  const old = p.headers[index];
  if (!old) return pair ? splice(p.lines, (p.headers.at(-1)?.at ?? p.head - 1) + 1, 0, line(pair)) : text;
  return splice(p.lines, old.at, 1, ...(pair ? [line(pair)] : []));
}

export function setNamedHeader(text: string, r: Parsed, name: string, value?: string) {
  const all = places(text, r).headers;
  const found = all.findIndex((h) => h.on && h.name.toLowerCase() === name.toLowerCase());
  if (found < 0 && value === undefined) return text;
  return setHeader(text, r, found < 0 ? all.length : found, value === undefined ? undefined : { name: found < 0 ? name : all[found].name, value, on: true });
}

export function setBody(text: string, r: Parsed, body: string) {
  const p = places(text, r);
  const add = body ? body.split("\n") : [];
  // Without a blank line after the headers there is no place for a body yet.
  if (p.body === p.endOfHeaders) return add.length ? splice(p.lines, p.endOfHeaders, 0, "", ...add) : text;
  const next = p.lines[p.bodyEnd];
  return splice(p.lines, p.body, p.bodyEnd - p.body, ...add, ...(add.length && next?.trim() ? [""] : []));
}

export const bodyOf = (text: string, r: Parsed) => {
  const p = places(text, r);
  return p.lines.slice(p.body, p.bodyEnd).join("\n");
};

/** Query parameters as written, in order. */
export function params(url: string): Pair[] {
  const at = url.indexOf("?");
  if (at < 0 || at === url.length - 1) return [];
  return url.slice(at + 1).split("&").map((part) => {
    const eq = part.indexOf("=");
    const plain = (s: string) => s.replace(/%(20|26|23|3D)/gi, decodeURIComponent);
    return { name: plain(eq < 0 ? part : part.slice(0, eq)), value: eq < 0 ? "" : plain(part.slice(eq + 1)), on: true };
  });
}

/** Only what would break the address is encoded; `{{variables}}` are not touched. */
const safe = (s: string) => s.replace(/\{\{.*?\}\}|[&# =]/g, (m) => (m.length > 1 ? m : encodeURIComponent(m)));

export function withParams(url: string, pairs: Pair[]) {
  const query = pairs.map((p) => `${safe(p.name)}=${safe(p.value)}`).join("&");
  return url.split("?")[0] + (query ? `?${query}` : "");
}

export function setTitle(text: string, r: Parsed, title: string) {
  const lines = text.split("\n");
  const has = lines[r.start - 1]?.startsWith("###");
  return splice(lines, r.start - 1, has ? 1 : 0, `### ${title}`);
}

export function duplicate(text: string, r: Parsed) {
  const lines = text.split("\n");
  const block = lines.slice(r.start - 1, r.end).filter((l) => DIRECTIVE.exec(l)?.[1] !== "name");
  if (block[0]?.startsWith("###")) block[0] = `### ${r.title} copy`;
  else block.unshift(`### ${r.title || "Request"} copy`);
  while (block.length && !block.at(-1)!.trim()) block.pop();
  const last = r.end >= lines.length;
  if (last) while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return last ? [...lines, "", ...block, ""].join("\n") : splice(lines, r.end, 0, ...block, "");
}

export const remove = (text: string, r: Parsed) => splice(text.split("\n"), r.start - 1, r.end - r.start + 1).replace(/\n+$/, "\n");

export const append = (text: string, title: string, url = "{{host}}/") => `${text.trimEnd()}${text.trim() ? "\n\n" : ""}### ${title}\nGET ${url}\n`;
