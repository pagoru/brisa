/** The caret on a tag's name shows what the tag is: its MDN summary, or the component's signature and package. */
import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { EditorView, showTooltip, type Tooltip } from "@codemirror/view";
import { renderInfo, type Info } from "./hover";
import { tagDoc, tagLink } from "./tagDocs";
import { tagAt } from "./tagMarks";

export type ComponentInfo = (view: EditorView, offset: number) => Promise<Info | null>;

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

function tooltipFor(state: EditorState, component?: ComponentInfo): Tooltip | null {
  const { head, empty } = state.selection.main;
  if (!empty) return null;
  const pair = tagAt(state, head);
  if (!pair?.name) return null;
  const nameFrom = pair.open.from + 1 + (/^<\s*/.exec(state.sliceDoc(pair.open.from, pair.open.to))![0].length - 1);
  const nameTo = nameFrom + pair.name.length;
  let onName = head >= nameFrom && head <= nameTo;
  if (!onName && pair.close) {
    const lead = /^<\/\s*/.exec(state.sliceDoc(pair.close.from, pair.close.to))?.[0].length ?? 0;
    onName = head >= pair.close.from + lead && head <= pair.close.from + lead + pair.name.length;
  }
  if (!onName) return null;
  const custom = /^[A-Z]/.test(pair.name) || pair.name.includes(".");
  const doc = tagDoc(pair.name);
  if (!custom && !doc) return null;
  return {
    pos: nameFrom,
    above: false,
    create(view) {
      const dom = element("div", "", "cm-tag-info");
      if (!custom) {
        dom.append(element("div", `<${pair.name}>`, "cm-tag-name"), element("div", doc, "cm-tag-doc"));
        const a = element("a", "MDN Web Docs", "cm-tag-source");
        (a as HTMLAnchorElement).href = tagLink(pair.name);
        (a as HTMLAnchorElement).target = "_blank";
        dom.append(a);
      } else if (component) {
        component(view, nameFrom + 1).then((info) => {
          if (info) dom.replaceChildren(renderInfo(info));
        }, () => {});
      }
      return { dom };
    },
  };
}

const hide = StateEffect.define<null>();

export const tagInfo = (component?: ComponentInfo) => [
  EditorView.domEventHandlers({
    // Switching files or tabs blurs the editor: the popup must not stay behind.
    blur: (_, view) => void view.dispatch({ effects: hide.of(null) }),
  }),
  StateField.define<Tooltip | null>({
    create: () => null,
    update(value, tr) {
      if (tr.docChanged || tr.effects.some((e) => e.is(hide))) return null;
      return tr.selection ? tooltipFor(tr.state, component) : value;
    },
    provide: (field) => showTooltip.from(field),
  }),
  EditorView.theme({
    ".cm-tag-info": { padding: "8px 12px", maxWidth: "380px", fontSize: "12px", lineHeight: "1.45" },
    ".cm-tag-name": { fontFamily: "var(--mono, monospace)", fontWeight: "bold", marginBottom: "4px" },
    ".cm-tag-doc": { color: "var(--text-dim)" },
    ".cm-tag-source": { display: "block", marginTop: "6px", color: "var(--syn-link)" },
  }),
];
