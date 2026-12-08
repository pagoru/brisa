/** Resting on a regular expression explains it, part by part. */
import { syntaxTree } from "@codemirror/language";
import { EditorView, hoverTooltip } from "@codemirror/view";
import { explain, parseRegex, type Regex } from "./regex";

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

/** The part of the pattern between two offsets, in the editor's regex colors. */
function colored(source: string, { tokens }: Regex, from: number, to: number) {
  const node = element("code");
  let at = from;
  for (const token of tokens) {
    const start = Math.max(token.from, from);
    const end = Math.min(token.to, to);
    if (start >= end) continue;
    node.append(source.slice(at, start));
    node.appendChild(element("span", source.slice(start, end), `cm-js-regex-${token.kind}`));
    at = end;
  }
  node.append(source.slice(at, to));
  return node;
}

/** The whole pattern, then a row per step. Pointing at a row marks its part in the pattern. */
export function renderRegex(source: string) {
  const dom = element("div", "", "cm-regex-info");
  const regex = parseRegex(source);
  try {
    new RegExp(source.slice(1, source.lastIndexOf("/")), regex.flags);
  } catch (error) {
    dom.appendChild(element("div", (error as Error).message, "invalid"));
    return dom;
  }
  const pattern = dom.appendChild(element("div", "", "pattern"));
  const show = (from = 0, to = 0) => {
    const parts = [[0, from], [from, to], [to, source.length]].map(([a, b]) => colored(source, regex, a, b));
    parts[1].className = "marked";
    pattern.replaceChildren(...parts);
  };
  show();
  const list = dom.appendChild(element("div", "", "steps"));
  for (const step of explain(regex, source.length)) {
    const row = list.appendChild(element("div", "", "step"));
    row.style.paddingLeft = `${step.depth * 16}px`;
    row.append(colored(source, regex, step.from, step.to), element("span", step.text));
    row.onmouseenter = () => show(step.from, step.to);
  }
  list.onmouseleave = () => show();
  return dom;
}

const hover = hoverTooltip((view, pos, side) => {
  const node = syntaxTree(view.state).resolveInner(pos, side);
  if (node.name !== "RegExp") return null;
  const source = view.state.sliceDoc(node.from, node.to);
  return { pos: node.from, end: node.to, above: false, create: () => ({ dom: renderRegex(source) }) };
});

const style = EditorView.theme({
  ".cm-regex-info": {
    maxWidth: "560px",
    maxHeight: "360px",
    overflow: "auto",
    padding: "6px 10px",
    fontSize: "12px",
    userSelect: "text",
    WebkitUserSelect: "text",
  },
  ".cm-regex-info code": { fontFamily: "var(--font-code)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  ".cm-regex-info .pattern": {
    paddingBottom: "6px",
    marginBottom: "4px",
    borderBottom: "1px solid var(--hover)",
    color: "var(--text-dim)",
  },
  ".cm-regex-info .marked": { background: "var(--selection)", borderRadius: "3px" },
  ".cm-regex-info .step": { display: "flex", alignItems: "baseline", gap: "12px", lineHeight: "20px" },
  ".cm-regex-info .step > code": { flex: "none", minWidth: "72px", maxWidth: "180px", color: "var(--text-dim)" },
  ".cm-regex-info .step > span": { fontFamily: "var(--font-ui)", color: "var(--editor-text)" },
  ".cm-regex-info .step:hover": { background: "var(--hover)" },
  ".cm-regex-info .invalid": { color: "var(--editor-text)", fontFamily: "var(--font-ui)" },
});

export const regexHover = [hover, style];
