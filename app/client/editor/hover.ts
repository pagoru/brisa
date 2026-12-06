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
const KINDS: Record<string, string> = {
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
      const paragraph = parent.appendChild(element("p"));
      const heading = /^#+ /.test(part);
      if (heading) paragraph.className = "heading";
      part.replace(/^#+ /, "").split(/`([^`\n]+)`/).forEach((piece, j) => {
        if (j % 2) paragraph.appendChild(element("code", piece, "inline"));
        else prose(paragraph, piece);
      });
    }
  });
}

export function renderInfo(info: Info) {
  const { docs, tags = [] } = info;
  const dom = element("div", "", "cm-type-info");
  dom.appendChild(signature(info));
  const body = element("div", "", "docs");
  markdown(body, docs);
  for (const { name, text } of tags) {
    const tag = body.appendChild(element("div", "", "tag"));
    tag.appendChild(element("b", `@${name}`));
    if (name === "example" && !text.includes("```")) {
      tag.appendChild(block(text));
    } else if (name === "param" || name === "template") {
      const [, subject, rest] = /^(\S*)\s*(?:-\s*)?([\s\S]*)$/.exec(text)!;
      tag.append(" ", element("code", subject, "hl-parameter"));
      markdown(tag, rest);
    } else markdown(tag, text);
  }
  if (body.childNodes.length) dom.appendChild(body);
  return dom;
}
