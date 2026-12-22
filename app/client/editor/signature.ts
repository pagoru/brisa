/** Signature help: while typing the arguments of a call, a card shows the signature with the current parameter marked. */
import { StateEffect, StateField } from "@codemirror/state";
import { closeHoverTooltips, EditorView, showTooltip, ViewPlugin, type Tooltip, type ViewUpdate } from "@codemirror/view";
import { KINDS } from "./hover";
import { cardHeld } from "./hoverGuard";

type Parts = [string, string][];
export type Signature = {
  from: number;
  selected: number;
  argument: number;
  items: { prefix: Parts; separator: string; suffix: Parts; params: { parts: Parts; docs: string }[]; docs: string }[];
};

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

const colored = (parent: HTMLElement, parts: Parts) =>
  parts.forEach(([text, kind]) => parent.appendChild(element("span", text, KINDS[kind] ? `hl-${KINDS[kind]}` : "")));

export function renderSignature({ items, selected, argument }: Signature) {
  const item = items[selected] ?? items[0];
  const dom = element("div", "", "cm-type-info");
  const head = dom.appendChild(element("div", "", "head"));
  head.append(element("span", "()", "ic fn"), element("span", "Signature", "badge"));
  if (items.length > 1) head.append(element("span", `${selected + 1} of ${items.length}  ↑ ↓`, "counter"));
  const code = dom.appendChild(element("code", "", "signature"));
  colored(code, item.prefix);
  // Past the last parameter, a rest parameter stays the active one.
  const active = Math.min(argument, item.params.length - 1);
  item.params.forEach((param, i) => {
    if (i) code.append(item.separator);
    const mark = code.appendChild(element("span", "", i === active ? "active" : ""));
    colored(mark, param.parts);
  });
  colored(code, item.suffix);
  const docs = [item.params[active]?.docs, item.docs].filter(Boolean);
  if (docs.length) {
    const body = dom.appendChild(element("div", "", "docs"));
    docs.forEach((text) => body.appendChild(element("p", text)));
  }
  return dom;
}

const set = StateEffect.define<{ pos: number; help: Signature } | null>();
const move = StateEffect.define<number>();

/** `ask` answers for the caret's offset; the card opens after `(` or `,` and follows the caret while it is open. */
export const signatureHelp = (ask: (view: EditorView, offset: number) => Promise<Signature | null>) => {
  const field = StateField.define<{ pos: number; help: Signature } | null>({
    create: () => null,
    update(value, tr) {
      for (const e of tr.effects) {
        if (e.is(set)) return e.value;
        if (e.is(move) && value) {
          const count = value.help.items.length;
          return { ...value, help: { ...value.help, selected: (value.help.selected + e.value + count) % count } };
        }
      }
      return value && tr.docChanged ? { ...value, pos: tr.changes.mapPos(value.pos) } : value;
    },
    provide: (f) =>
      showTooltip.compute([f], (state): Tooltip | null => {
        const value = state.field(f);
        return value && { pos: value.pos, above: true, create: () => ({ dom: renderSignature(value.help) }) };
      }),
  });
  const watch = ViewPlugin.define((view) => {
    let timer = 0;
    return {
      update(u: ViewUpdate) {
        if (!u.docChanged && !u.selectionSet) return;
        const open = !!u.state.field(field);
        const typed = u.transactions.some((t) => t.isUserEvent("input.type") || t.isUserEvent("delete"));
        const caret = u.state.selection.main.head;
        const before = u.state.sliceDoc(Math.max(0, caret - 1), caret);
        // Opens on `(` and `,`; once open, every keystroke and caret move refreshes the marked parameter.
        if (!open && !(typed && (before === "(" || before === ","))) return;
        clearTimeout(timer);
        timer = window.setTimeout(async () => {
          const doc = view.state.doc;
          const help = await ask(view, view.state.selection.main.head).catch(() => null);
          if (view.state.doc !== doc) return;
          view.dispatch({ effects: set.of(help && { pos: help.from, help }) });
        }, 60);
      },
      destroy: () => clearTimeout(timer),
    };
  });
  const keys = EditorView.domEventHandlers({
    keydown(event, view) {
      if (!view.state.field(field)) return false;
      if (event.key === "Escape") return view.dispatch({ effects: set.of(null) }), true;
      const items = view.state.field(field)!.help.items.length;
      // Arrow keys switch overloads only while the card is open and the completion list is not.
      if (items > 1 && (event.key === "ArrowUp" || event.key === "ArrowDown") && !view.dom.querySelector(".cm-tooltip-autocomplete")) {
        view.dispatch({ effects: move.of(event.key === "ArrowUp" ? -1 : 1) });
        return true;
      }
      return false;
    },
    // Pressing the mouse in a hover card takes the focus too, and its text is there to be selected.
    blur: (_, view) => void view.dispatch({ effects: cardHeld() ? set.of(null) : [set.of(null), closeHoverTooltips] }),
  });
  return [field, watch, keys];
};
