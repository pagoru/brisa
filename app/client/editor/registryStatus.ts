/** The search progress at the bottom of the completion popup: a spinner for each registry, then what it found. */
import { completionStatus, currentCompletions } from "@codemirror/autocomplete";
import { StateEffect, StateField } from "@codemirror/state";
import { showTooltip, ViewPlugin, type EditorView, type Tooltip } from "@codemirror/view";
import { STATUS_EVENT, type Status } from "./registry";

const set = StateEffect.define<Status | null>();

/** The status of the search for the word at the cursor, `null` when none runs. */
const field = StateField.define<Status | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(set)) return e.value;
    return value;
  },
  // Where no popup is open yet (the language service had no rows), the status shows on its own above the cursor.
  // It hides as soon as the popup exists, which carries it as its footer.
  provide: (f) =>
    showTooltip.compute([f, "selection"], (state): Tooltip | null => {
      const status = state.field(f);
      // Never beside the popup: its footer carries the progress.
      if (!status || completionStatus(state)) return null;
      return { pos: state.selection.main.head, above: true, strictSide: true, arrow: false, create: () => ({ dom: render(status, "registry-status") }) };
    }),
});

const names: Record<string, string> = { std: "@std", jsr: "JSR", npm: "npm" };

function render(status: Status, className: string) {
  const dom = document.createElement("div");
  dom.className = className;
  const list = document.createElement("span");
  list.className = "registry-list";
  let busy = false;
  let failed = false;
  for (const [id, p] of Object.entries(status.progress)) {
    const row = document.createElement("span");
    row.className = `registry-row ${p.state}`;
    const mark = document.createElement("span");
    mark.className = p.state === "searching" ? "registry-spinner" : "registry-mark";
    mark.textContent = p.state === "done" ? "✓" : p.state === "failed" ? "✕" : "";
    const text = document.createElement("span");
    const name = names[id] ?? id;
    text.textContent = p.state === "searching" ? name : p.state === "failed" ? `${name} failed` : `${name} ${p.count}`;
    if (p.error) row.title = p.error;
    busy ||= p.state === "searching";
    failed ||= p.state === "failed";
    row.append(mark, text);
    list.append(row);
  }
  const note = document.createElement("span");
  note.className = "registry-note";
  const noConfig = Object.values(status.progress).find((p) => p.error?.startsWith("No deno.json"));
  note.textContent = noConfig ? "No deno.json for this file" : busy ? "Searching…" : failed ? "Offline?" : "Search done";
  dom.append(list, note);
  return dom;
}

/** `Tab accept · Ctrl+Space search packages`, with the keys drawn as keys. */
function keys() {
  const dom = document.createElement("span");
  dom.className = "registry-keys";
  const key = (text: string) => {
    const k = document.createElement("kbd");
    k.textContent = text;
    return k;
  };
  const mod = /Mac/.test(navigator.platform) ? "Cmd" : "Ctrl";
  dom.append(key("Tab"), " accept · ", key(mod), "+", key("Space"), " search packages · ", key("Esc"), " close");
  return dom;
}

const bridge = ViewPlugin.define((view: EditorView) => {
  let hide: number | undefined;
  let status: Status | null = null;
  let frame = 0;

  /** The footer is a child of the popup's tooltip, beside its list, which the popup redraws on its own. */
  const footer = () => {
    frame = 0;
    const popup = document.querySelector<HTMLElement>(".cm-tooltip-autocomplete");
    const mine = popup?.querySelector(":scope > .registry-foot");
    if (!popup) return;
    const next = status ? render(status, "registry-foot") : bar();
    // Keys on the left, as in the design; the search progress, or what the list holds, on the right.
    const right = [...next.childNodes];
    next.replaceChildren(keys(), ...right);
    if (mine) mine.replaceWith(next);
    else popup.append(next);
  };
  const bar = () => {
    const dom = document.createElement("div");
    dom.className = "registry-foot";
    const rows = currentCompletions(view.state) as unknown as { section?: { name: string } | string }[];
    const count = (name: string) => rows.filter((r) => (typeof r.section === "string" ? r.section : r.section?.name) === name).length;
    const note = document.createElement("span");
    note.className = "registry-note";
    const parts = [["Local", count("Local")], ["Installed", count("Installed libraries")]].filter(([, n]) => n);
    note.textContent = parts.map(([name, n]) => `${name} ${n}`).join(" · ") || `${rows.length} items`;
    dom.append(note);
    return dom;
  };
  const later = () => {
    if (!frame) frame = requestAnimationFrame(footer);
  };

  const show = (event: Event) => {
    if (!view.hasFocus) return;
    status = (event as CustomEvent<Status | null>).detail;
    window.clearTimeout(hide);
    view.dispatch({ effects: set.of(status) });
    later();
    if (!status) return;
    const busy = Object.values(status.progress).some((p) => p.state === "searching");
    // Without a popup the status is only a hint; it leaves when the search ends.
    if (!busy) hide = window.setTimeout(() => view.dispatch({ effects: set.of(completionStatus(view.state) ? status : null) }), 1500);
  };
  window.addEventListener(STATUS_EVENT, show);
  return {
    update() {
      // The popup closed: the search no longer matters.
      if (status && !completionStatus(view.state) && !Object.values(status.progress).some((p) => p.state === "searching")) {
        status = null;
        queueMicrotask(() => view.dispatch({ effects: set.of(null) }));
      }
      later();
    },
    destroy() {
      window.removeEventListener(STATUS_EVENT, show);
      cancelAnimationFrame(frame);
      window.clearTimeout(hide);
    },
  };
});

export const registryStatus = [field, bridge];
