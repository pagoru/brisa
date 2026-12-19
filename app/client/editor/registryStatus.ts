/** A small tooltip above the cursor while a package search runs: a spinner for each registry, then what it found. */
import { StateEffect, StateField } from "@codemirror/state";
import { showTooltip, ViewPlugin, type EditorView, type Tooltip } from "@codemirror/view";
import { STATUS_EVENT, type Status } from "./registry";

const set = StateEffect.define<Status | null>();

const field = StateField.define<Status | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(set)) return e.value;
    return value;
  },
  provide: (f) =>
    showTooltip.compute([f, "selection"], (state): Tooltip | null => {
      const status = state.field(f);
      if (!status) return null;
      return { pos: state.selection.main.head, above: true, strictSide: true, arrow: false, create: () => ({ dom: render(status) }) };
    }),
});

const names: Record<string, string> = { std: "@std", jsr: "JSR" };

function render(status: Status) {
  const dom = document.createElement("div");
  dom.className = "registry-status";
  for (const [id, p] of Object.entries(status.progress)) {
    const row = document.createElement("div");
    row.className = `registry-row ${p.state}`;
    const mark = document.createElement("span");
    mark.className = p.state === "searching" ? "registry-spinner" : "registry-mark";
    mark.textContent = p.state === "done" ? "✓" : p.state === "failed" ? "✕" : "";
    const text = document.createElement("span");
    text.textContent =
      p.state === "searching"
        ? `Searching ${names[id] ?? id} on jsr.io…`
        : p.state === "failed"
          ? `${names[id] ?? id}: ${p.error?.startsWith("No deno.json") ? p.error : "could not search (offline?)"}`
          : `${names[id] ?? id}: ${p.count} found`;
    if (p.error) row.title = p.error;
    row.append(mark, text);
    dom.append(row);
  }
  return dom;
}

const bridge = ViewPlugin.define((view: EditorView) => {
  let hide: number | undefined;
  const show = (event: Event) => {
    if (!view.hasFocus) return;
    const status = (event as CustomEvent<Status | null>).detail;
    window.clearTimeout(hide);
    view.dispatch({ effects: set.of(status) });
    if (!status) return;
    const busy = Object.values(status.progress).some((p) => p.state === "searching");
    const failed = Object.values(status.progress).some((p) => p.state === "failed");
    // Results speak for themselves; a failure stays a little longer.
    if (!busy) hide = window.setTimeout(() => view.dispatch({ effects: set.of(null) }), failed ? 5000 : 1500);
  };
  window.addEventListener(STATUS_EVENT, show);
  return { destroy: () => window.removeEventListener(STATUS_EVENT, show) };
});

export const registryStatus = [field, bridge];
