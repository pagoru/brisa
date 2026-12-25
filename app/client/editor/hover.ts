/** The documentation popup: the signature, then the JSDoc text and its tags. */
import { tsxLanguage } from "@codemirror/lang-javascript";
import { highlightCode } from "@lezer/highlight";
import { syntax } from "./theme";

export type Info = {
  from: number;
  to: number;
  code: string;
  /** The signature split by the type service into [text, kind]. */
  parts?: [string, string][];
  docs: string;
  tags?: { name: string; text: string }[];
};

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

/** Colors for the kinds TypeScript names; the rest keeps the text color. */
export const KINDS: Record<string, string> = {
  keyword: "keyword",
  stringLiteral: "string",
  numericLiteral: "number",
  functionName: "function",
  methodName: "function",
  propertyName: "property",
  enumMemberName: "property",
  parameterName: "parameter",
  className: "type",
  interfaceName: "type",
  enumName: "type",
  aliasName: "type",
  typeParameterName: "type",
  moduleName: "type",
};

function signature({ code, parts }: Info) {
  const node = element("code", "", "signature");
  // `module <path>` is written by the service itself.
  const found = parts ?? (code.startsWith("module ") ? [["module", "keyword"], [code.slice(6), "stringLiteral"]] : []);
  // "(method)", "(property)" and the like are labels, not code.
  const label = /^\([\w ]+\) /.exec(code)?.[0] ?? "";
  if (label) node.appendChild(element("span", label, "hl-label"));
  let skip = label.length;
  for (const [text, kind] of found.length ? found : [[code, "text"]]) {
    const shown = text.slice(skip);
    skip = Math.max(0, skip - text.length);
    if (shown) node.appendChild(element("span", shown, KINDS[kind] ? `hl-${KINDS[kind]}` : ""));
  }
  return node;
}

/** An example block, colored like the editor. */
function block(text: string) {
  const node = element("pre");
  highlightCode(
    text,
    tsxLanguage.parser.parse(text),
    syntax,
    (piece, classes) => node.appendChild(element("span", piece, classes)),
    () => node.append("\n"),
  );
  return node;
}

/** [label](url) and bare addresses, colored; the address shows on hover. */
function prose(parent: HTMLElement, text: string) {
  text.split(/(\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s)]+)/).forEach((piece, i) => {
    if (!(i % 2)) return parent.append(piece);
    const [, label, url] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(piece) ?? [, piece, piece];
    const link = parent.appendChild(element("span", label, "hl-link"));
    link.title = url!;
  });
}

/** The Markdown that JSDoc comments really use: fenced code, `code`, [links](url) and {@link}. */
function markdown(parent: HTMLElement, text: string) {
  const linked = text.replace(/\{@link(?:code|plain)?\s+([^}|\s]+)(?:[|\s]+([^}]+))?\}/g, (_, target, label) =>
    /^https?:/.test(target) ? `[${label ?? target}](${target})` : `\`${label ?? target}\``);
  linked.split(/^```.*$/m).forEach((part, i) => {
    const body = part.replace(/^\n+|\s+$/g, "");
    if (!body) return;
    if (i % 2) return parent.appendChild(block(body));
    for (const part of body.split(/\n{2,}/)) {
      const lines = part.split("\n");
      if (lines.every((l) => /^\s*\|/.test(l))) {
        table(parent, lines);
        continue;
      }
      if (lines.every((l) => /^\s*[-*] /.test(l) || /^\s{2,}\S/.test(l))) {
        const list = parent.appendChild(element("ul"));
        for (const l of lines) {
          if (/^\s*[-*] /.test(l)) inline(list.appendChild(element("li")), l.replace(/^\s*[-*] /, ""));
          else inline(list.lastElementChild as HTMLElement, ` ${l.trim()}`);
        }
        continue;
      }
      const paragraph = parent.appendChild(element("p"));
      const level = /^(#+) /.exec(part)?.[1].length;
      if (level) paragraph.className = `heading h${Math.min(level, 3)}`;
      inline(paragraph, level ? part.replace(/^#+ /, "") : part.replace(/\n/g, " "));
    }
  });
}

/** `code` spans, links and plain text. */
function inline(parent: HTMLElement, text: string) {
  text.split(/`([^`\n]+)`/).forEach((piece, j) => {
    if (j % 2) parent.appendChild(element("code", piece, "inline"));
    else prose(parent, piece);
  });
}

/** A Markdown table: the first row is the header, a row of dashes follows it. */
function table(parent: HTMLElement, lines: string[]) {
  const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const [head, ...rest] = lines;
  const rows = rest.filter((l) => !/^[\s|:-]+$/.test(l));
  const node = parent.appendChild(element("table"));
  const top = node.appendChild(element("thead")).appendChild(element("tr"));
  for (const c of cells(head)) inline(top.appendChild(element("th")), c);
  const body = node.appendChild(element("tbody"));
  for (const r of rows) {
    const row = body.appendChild(element("tr"));
    for (const c of cells(r)) inline(row.appendChild(element("td")), c);
  }
}

/** The kind a signature starts with, and the letter its icon shows. */
const ICONS: Record<string, [string, string]> = {
  function: ["ƒ", "fn"], method: ["m", "fn"], property: ["p", "prop"], class: ["C", "type"], interface: ["I", "type"],
  type: ["T", "type"], enum: ["E", "type"], const: ["c", "var"], let: ["v", "var"], var: ["v", "var"],
  parameter: ["p", "var"], module: ["M", "mod"], namespace: ["M", "mod"], alias: ["a", "mod"],
};

/** `(method) Foo.bar(): void` or `function parseArgs<T>(…)`: its kind and name, when it has them. */
export function describe(code: string) {
  const label = /^\(([\w ]+)\) /.exec(code)?.[1];
  const rest = label ? code.slice(label.length + 3) : code;
  const word = /^(?:(?:export|declare|async|abstract|default)\s+)*(function|class|interface|type|enum|namespace|const|let|var)\s+/.exec(rest);
  const kind = (label ?? word?.[1] ?? "").replace(/^local /, "").replace(/^(getter|setter)$/, "property");
  let named = word ? rest.slice(word[0].length) : rest;
  // `Array<Item>.reduce<number>(…)` is `Array.reduce`.
  for (let before = ""; before !== named;) named = (before = named).replace(/^([\w$.#]+)<(?:[^<>]|<[^<>]*>)*>(?=\.)/, "$1");
  const name = /^([\w$.#]+)/.exec(named)?.[1];
  return { kind, name: kind || word ? name : undefined };
}

function header(info: Info, dom: HTMLElement, deprecated: boolean) {
  const { kind, name } = describe(info.code);
  if (!name) return;
  const [letter, tone] = ICONS[kind] ?? ["•", "mod"];
  const row = dom.appendChild(element("div", "", "head"));
  row.append(element("span", letter, `ic ${tone}`), element("span", name, "name"));
  if (kind) row.append(element("span", kind, "badge"));
  if (deprecated) row.append(element("span", "deprecated", "badge warn"));
}

/** A section of the card: a small caption, then its content. */
function section(parent: HTMLElement, title: string) {
  const node = parent.appendChild(element("div", "", "sec"));
  node.appendChild(element("h5", title));
  return node;
}

const TAGS: Record<string, string> = { returns: "Returns", return: "Returns", throws: "Throws", see: "See", since: "Since", default: "Default" };

/** The docs text and its tags as sections; undefined when there is nothing to show. */
export function renderDocs(docs: string, tags: { name: string; text: string }[] = []) {
  const body = element("div", "", "docs");
  const deprecated = tags.find((t) => t.name === "deprecated");
  markdown(body, docs);
  if (deprecated) markdown(body.appendChild(element("div", "", "deprecated")), deprecated.text ? `Deprecated: ${deprecated.text}` : "Deprecated");
  const params = tags.filter((t) => t.name === "param" || t.name === "template");
  if (params.length) {
    const table = section(body, "Parameters").appendChild(element("div", "", "params"));
    for (const { text } of params) {
      const [, subject, rest] = /^(\S*)\s*(?:-\s*)?([\s\S]*)$/.exec(text)!;
      table.appendChild(element("code", subject, "hl-parameter"));
      markdown(table.appendChild(element("div")), rest);
    }
  }
  for (const { name, text } of tags) {
    if (name === "param" || name === "template" || name === "deprecated") continue;
    if (name === "example" && !text.includes("```")) section(body, "Example").appendChild(block(text));
    else markdown(section(body, TAGS[name] ?? name[0].toUpperCase() + name.slice(1)), text);
  }
  return body;
}

export function renderInfo(info: Info) {
  const { docs, tags = [] } = info;
  const dom = element("div", "", "cm-type-info");
  header(info, dom, tags.some((t) => t.name === "deprecated"));
  dom.appendChild(signature(info));
  const body = renderDocs(docs, tags);
  if (body.childNodes.length) dom.appendChild(body);
  return dom;
}

/** The header row for a declaration line (`export async function load(`), for a card with no signature. */
export function declarationHeader(code: string, deprecated: boolean) {
  const dom = element("div");
  header({ from: 0, to: 0, code, docs: "" }, dom, deprecated);
  return dom.firstElementChild;
}
