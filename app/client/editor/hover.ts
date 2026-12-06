/** The documentation popup: the signature, then the JSDoc text and its tags. */

export type Info = {
  from: number;
  to: number;
  code: string;
  docs: string;
  tags?: { name: string; text: string }[];
};

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

/** The Markdown that JSDoc comments really use: fenced code, `code`, [links](url) and {@link}. */
function markdown(parent: HTMLElement, text: string) {
  const linked = text.replace(/\{@link(?:code|plain)?\s+([^}|\s]+)(?:[|\s]+([^}]+))?\}/g, (_, target, label) =>
    `\`${label ?? target}\``);
  linked.split(/^```.*$/m).forEach((part, i) => {
    const body = part.replace(/^\n+|\s+$/g, "");
    if (!body) return;
    if (i % 2) return parent.appendChild(element("pre", body));
    for (const block of body.split(/\n{2,}/)) {
      const paragraph = parent.appendChild(element("p"));
      const heading = /^#+ /.test(block);
      if (heading) paragraph.className = "heading";
      const prose = block.replace(/^#+ /, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
      prose.split(/`([^`\n]+)`/).forEach((piece, j) => paragraph.append(j % 2 ? element("code", piece) : piece));
    }
  });
}

export function renderInfo({ code, docs, tags = [] }: Info) {
  const dom = element("div", "", "cm-type-info");
  dom.appendChild(element("code", code, "signature"));
  const body = element("div", "", "docs");
  markdown(body, docs);
  for (const { name, text } of tags) {
    const tag = body.appendChild(element("div", "", "tag"));
    tag.appendChild(element("b", `@${name}`));
    if (name === "example" && !text.includes("```")) {
      tag.appendChild(element("pre", text));
    } else if (name === "param" || name === "template") {
      const [, subject, rest] = /^(\S*)\s*(?:-\s*)?([\s\S]*)$/.exec(text)!;
      tag.append(" ", element("code", subject));
      markdown(tag, rest);
    } else markdown(tag, text);
  }
  if (body.childNodes.length) dom.appendChild(body);
  return dom;
}
