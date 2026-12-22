/** Go to Line: a small card over the top of the text, in the style of the other editor popups. */
import { Prec, StateEffect, StateField, type Text } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers, showPanel, type Panel, type ViewUpdate } from "@codemirror/view";

/**
 * Where `12`, `12:5`, `:5`, `+3`, `-3` or `50%` leads from the line `current`, as an offset.
 * Columns count from 1, like the position badge. Too far stops at the end; null when it is not a place.
 */
export function placeOf(input: string, doc: Text, current: number): number | null {
  const [, sign, digits, percent, column] = /^([+-])?(\d+)?(%)?(?::(\d+))?$/.exec(input.trim()) ?? [];
  if (digits ? false : !column || sign || percent) return null;
  let number = digits ? Number(digits) : current;
  if (percent) number = Math.round((doc.lines * number) / 100);
  if (sign) number = current + (sign === "-" ? -number : number);
  const line = doc.line(Math.max(1, Math.min(doc.lines, number)));
  return Math.min(line.to, line.from + Math.max(0, Number(column ?? 1) - 1));
}

const show = StateEffect.define<boolean>();

const shown = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => tr.effects.reduce((last, effect) => (effect.is(show) ? effect.value : last), value),
  provide: (field) => showPanel.from(field, (open) => (open ? card : null)),
});

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown>, ...children: (Node | string)[]) {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
}

const currentLine = (view: EditorView) => view.state.doc.lineAt(view.state.selection.main.head).number;

function close(view: EditorView) {
  if (view.state.field(shown)) view.dispatch({ effects: show.of(false) });
}

function card(view: EditorView): Panel {
  const field = element("input", {
    value: String(currentLine(view)),
    placeholder: "Line:column",
    ariaLabel: "Go to line",
    spellcheck: false,
    autocomplete: "off",
  });
  const lines = element("span", { className: "goto-lines" });
  const count = () => (lines.textContent = `${view.state.doc.lines} ${view.state.doc.lines === 1 ? "line" : "lines"}`);
  count();
  const place = () => placeOf(field.value, view.state.doc, currentLine(view));

  const dom = element(
    "div",
    { className: "goto-line" },
    element(
      "div",
      { className: "goto-card", role: "dialog", ariaLabel: "Go to line" },
      element("div", { className: "goto-row" }, element("label", {}, "Go to line"), field),
      element(
        "div",
        { className: "goto-foot" },
        element("span", { className: "goto-keys" }, element("kbd", {}, "Enter"), " go  ", element("kbd", {}, "Esc"), " close"),
        lines,
      ),
    ),
  );
  // The card's own keys win over the window's, as in the find bar.
  dom.dataset.find = "";

  field.oninput = () => field.classList.toggle("bad", !!field.value.trim() && place() === null);
  dom.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      const at = place();
      if (at !== null) {
        view.dispatch({
          selection: { anchor: at },
          effects: [show.of(false), EditorView.scrollIntoView(at, { y: "center" })],
          userEvent: "select",
        });
        view.focus();
      }
    } else if (e.key === "Escape") {
      close(view);
      view.focus();
    } else if (!runScopeHandlers(view, e, "search-panel")) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // A click elsewhere closes it. Another window coming to the front does not.
  dom.addEventListener("focusout", (e) => {
    if (dom.contains(e.relatedTarget as Node | null) || !document.hasFocus()) return;
    // Not during an update: CodeMirror may be the one taking the card away.
    queueMicrotask(() => dom.isConnected && !dom.contains(document.activeElement) && close(view));
  });
  // A press on the card's own text keeps the caret in the field.
  dom.onmousedown = (e) => e.target !== field && e.preventDefault();

  return {
    dom,
    top: true,
    mount() {
      field.focus();
      field.select();
    },
    update: (update: ViewUpdate) => void (update.docChanged && count()),
  };
}

/** Opens the card with the current line selected, or selects what it holds when it is open. */
export function openGotoLine(view: EditorView) {
  if (!view.state.field(shown, false)) view.dispatch({ effects: show.of(true) });
  const field = view.dom.querySelector<HTMLInputElement>(".goto-line input");
  field?.focus();
  field?.select();
  return true;
}

/** The second key is CodeMirror's own for its bar, which would open instead. */
export const gotoLineCard = [shown, Prec.high(keymap.of([{ key: "Mod-Alt-g", run: openGotoLine }]))];
