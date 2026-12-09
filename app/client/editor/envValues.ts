import { EditorState, RangeSetBuilder, StateEffect, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, showPanel, type DecorationSet } from "@codemirror/view";

/** `.env`, `.env.local`, `.env.production`... */
export const isEnvFile = (path: string) => /^\.env(\..+)?$/.test(path.split("/").pop()!);

export type Value = { name: string; from: number; to: number };

const LINE = /^(\s*(?:export\s+)?)([A-Za-z_][\w.-]*)(\s*=\s*)(.*)$/;

/** Where the value of a `KEY=value` line is. Comments, blank lines and empty values have none. */
export function findValue(line: string, offset = 0): Value | undefined {
  const match = LINE.exec(line);
  if (!match) return;
  const [, head, name, equals, rest] = match;
  let length: number;
  const quote = rest[0];
  if (quote === '"' || quote === "'" || quote === "`") {
    const close = rest.indexOf(quote, 1);
    length = close < 0 ? rest.length : close + 1;
  } else {
    // A `#` after a space starts a comment.
    length = /\s#/.exec(rest)?.index ?? rest.length;
  }
  const value = rest.slice(0, length).trimEnd();
  if (!value) return;
  const from = offset + head.length + name.length + equals.length;
  return { name, from, to: from + value.length };
}

export function findValues(text: string): Value[] {
  const found: Value[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const value = findValue(line, at);
    if (value) found.push(value);
    at += line.length + 1;
  }
  return found;
}

const MASK = "••••••••";

/** Reveal or hide one variable, or all of them. */
const toggle = StateEffect.define<string>();
const toggleAll = StateEffect.define<boolean>();

type Reveal = { all: boolean; shown: ReadonlySet<string> };

/** Never saved: every open starts with all values hidden. */
const reveal = StateField.define<Reveal>({
  create: () => ({ all: false, shown: new Set() }),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(toggleAll)) value = { all: effect.value, shown: new Set() };
      else if (effect.is(toggle)) {
        const shown = new Set(value.shown);
        // Under "show all", a single toggle hides just that one.
        if (value.all) return { all: false, shown: new Set(findValues(tr.state.doc.toString()).map((v) => v.name).filter((n) => n !== effect.value)) };
        if (!shown.delete(effect.value)) shown.add(effect.value);
        value = { ...value, shown };
      }
    }
    return value;
  },
});

const isShown = (state: EditorState, name: string) => {
  const { all, shown } = state.field(reveal);
  return all || shown.has(name);
};

class Mask extends WidgetType {
  constructor(readonly name: string) {
    super();
  }
  override eq(other: Mask) {
    return other.name === this.name;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "cm-env-mask";
    span.textContent = MASK;
    span.title = "Click to show and edit";
    span.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const at = view.posAtDOM(span);
      const value = findValue(view.state.doc.lineAt(at).text, view.state.doc.lineAt(at).from);
      view.dispatch({
        effects: toggle.of(this.name),
        selection: value ? { anchor: value.to } : undefined,
      });
      view.focus();
    });
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

/** The eye after a shown value, to hide it again. */
class Hide extends WidgetType {
  constructor(readonly name: string) {
    super();
  }
  override eq(other: Hide) {
    return other.name === this.name;
  }
  toDOM(view: EditorView) {
    const button = document.createElement("span");
    button.className = "cm-env-hide";
    button.textContent = "hide";
    button.title = "Hide this value";
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      view.dispatch({ effects: toggle.of(this.name) });
    });
    return button;
  }
  ignoreEvent() {
    return true;
  }
}

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const value of findValues(state.doc.toString())) {
    if (isShown(state, value.name)) ranges.push(Decoration.widget({ widget: new Hide(value.name), side: 1 }).range(value.to));
    else ranges.push(Decoration.replace({ widget: new Mask(value.name) }).range(value.from, value.to));
  }
  return Decoration.set(ranges, true);
}

const masks = StateField.define<DecorationSet>({
  create: decorations,
  update: (value, tr) => (tr.docChanged || tr.effects.some((e) => e.is(toggle) || e.is(toggleAll)) ? decorations(tr.state) : value),
  provide: (field) => [EditorView.decorations.from(field), EditorView.atomicRanges.of((view) => view.state.field(field))],
});

/** Hidden values are replaced by the mask in what is copied; cutting them is refused. */
const clipboard = EditorView.domEventHandlers({
  copy(event, view) {
    return filter(event, view, false);
  },
  cut(event, view) {
    return filter(event, view, true);
  },
});

function filter(event: ClipboardEvent, view: EditorView, cut: boolean) {
  const { state } = view;
  const hidden = findValues(state.doc.toString()).filter((v) => !isShown(state, v.name));
  const parts: string[] = [];
  let touched = false;
  for (const range of state.selection.ranges) {
    if (range.empty) continue;
    let text = "";
    let at = range.from;
    for (const v of hidden.filter((h) => h.to > range.from && h.from < range.to)) {
      touched = true;
      text += state.sliceDoc(at, Math.max(at, v.from)) + MASK;
      at = Math.min(v.to, range.to);
    }
    parts.push(text + state.sliceDoc(at, range.to));
  }
  if (!touched) return false;
  event.preventDefault();
  if (!cut) event.clipboardData?.setData("text/plain", parts.join(state.lineBreak));
  return true;
}

function panel(view: EditorView) {
  const dom = document.createElement("div");
  dom.className = "cm-env-panel";
  const label = document.createElement("span");
  const button = document.createElement("button");
  button.type = "button";
  button.addEventListener("click", () => {
    view.dispatch({ effects: toggleAll.of(!view.state.field(reveal).all) });
    view.focus();
  });
  dom.append(label, button);
  const sync = () => {
    const all = view.state.field(reveal).all;
    label.textContent = all ? "Values are visible. " : "Values are hidden. ";
    button.textContent = all ? "Hide all" : "Show all";
  };
  sync();
  return { dom, top: true, update: sync };
}

const style = EditorView.baseTheme({
  ".cm-env-mask": { color: "var(--editor-gutter)", background: "var(--hover)", borderRadius: "3px", padding: "0 4px", cursor: "pointer", letterSpacing: "1px" },
  ".cm-env-hide": { marginLeft: "8px", color: "var(--editor-gutter)", cursor: "pointer", fontSize: "11px", textDecoration: "underline" },
  ".cm-env-panel": { padding: "2px 8px", fontSize: "12px", color: "var(--editor-gutter)" },
  ".cm-env-panel button": { background: "none", border: "none", color: "var(--accent, inherit)", cursor: "pointer", textDecoration: "underline", font: "inherit" },
});

export const envValues = [reveal, masks, clipboard, showPanel.of(panel), style];
