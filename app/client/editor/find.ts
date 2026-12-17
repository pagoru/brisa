/** Find and replace in the file, as a bar above the text. CodeMirror does the searching. */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { EditorView, runScopeHandlers, type Panel, type ViewUpdate } from "@codemirror/view";
import { switches, switchFor, type Options } from "../find/options";
import "../find/find.css";
import { K } from "../keys";
import { shortcut, withShortcut } from "../keymap";

/** Counting stops here, so a huge file stays quick. */
const LIMIT = 1000;

/** ⌘F shows the find row; ⌘R the replace row too. */
export function openFind(view: EditorView, replace: boolean) {
  openSearchPanel(view);
  const bar = view.dom.querySelector<HTMLElement>(".findbar");
  if (!bar) return true;
  if (replace) bar.classList.add("replacing");
  const field = bar.querySelector<HTMLInputElement>("[main-field]")!;
  field.focus();
  field.select();
  return true;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown>, ...children: Node[]) {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
}

function findBar(view: EditorView): Panel {
  let query = getSearchQuery(view.state);

  const input = (placeholder: string, value: string) =>
    element("input", { placeholder, value, spellcheck: false, autocapitalize: "off", autocomplete: "off" });
  const field = input("Find", query.search);
  field.setAttribute("main-field", "true");
  const replacement = input("Replace", query.replace);
  const count = element("span", { className: "count" });

  const button = (label: string, title: string, run: () => void) =>
    element("button", {
      type: "button",
      // Tab goes from one field to the other, past the buttons.
      tabIndex: -1,
      textContent: label,
      title,
      // Keeps the caret in the field.
      onmousedown: (e: MouseEvent) => e.preventDefault(),
      onclick: run,
    });

  const options: Options = {
    caseSensitive: query.caseSensitive,
    wholeWord: query.wholeWord,
    regexp: query.regexp,
  };
  const toggles = switches.map(({ name, label, title }) => {
    const made = button(label, title, () => toggle(name));
    made.classList.toggle("on", options[name]);
    return [name, made] as const;
  });

  /** Sends what is typed to CodeMirror and jumps to the first match from the selection on. */
  function commit() {
    const next = new SearchQuery({
      search: field.value,
      replace: replacement.value,
      literal: !options.regexp,
      ...options,
    });
    if (next.eq(query)) return;
    const looking = next.search !== query.search || next.regexp !== query.regexp ||
      next.caseSensitive !== query.caseSensitive || next.wholeWord !== query.wholeWord;
    query = next;
    view.dispatch({ effects: setSearchQuery.of(next) });
    if (looking && next.valid) {
      const from = view.state.selection.main.from;
      let found = next.getCursor(view.state, from).next();
      if (found.done) found = next.getCursor(view.state).next();
      if (!found.done) {
        view.dispatch({
          selection: { anchor: found.value.from, head: found.value.to },
          effects: EditorView.scrollIntoView(found.value.from, { y: "center" }),
          userEvent: "select.search",
        });
      }
    }
    tally();
  }

  function toggle(name: keyof Options) {
    options[name] = !options[name];
    for (const [other, made] of toggles) made.classList.toggle("on", options[other]);
    commit();
  }

  /** "3/17", or how many there are when none is selected. */
  function tally() {
    field.classList.toggle("bad", !!field.value && !query.valid);
    let total = 0;
    let current = 0;
    if (query.valid) {
      const selected = view.state.selection.main;
      const cursor = query.getCursor(view.state);
      for (let next = cursor.next(); !next.done && total < LIMIT; next = cursor.next()) {
        total++;
        if (next.value.from === selected.from && next.value.to === selected.to) current = total;
      }
    }
    const all = total === LIMIT ? `${LIMIT}+` : `${total}`;
    count.textContent = !field.value ? "" : !query.valid ? "Bad pattern" : !total ? "No results"
      : current ? `${current}/${all}` : `${all} found`;
    count.classList.toggle("none", !!field.value && !total);
  }

  const dom = element(
    "div",
    { className: "findbar" },
    element(
      "div",
      { className: "row" },
      field,
      ...toggles.map(([, made]) => made),
      count,
      button("↑", `Previous match (${[shortcut("FindPrevious"), K("⇧Enter")].filter(Boolean).join(" or ")})`, () => findPrevious(view)),
      button("↓", `Next match (${[shortcut("FindNext"), "Enter"].filter(Boolean).join(" or ")})`, () => findNext(view)),
      button("⇄", withShortcut("Replace", "Replace"), () => dom.classList.toggle("replacing")),
      button("×", "Close (Esc)", () => closeSearchPanel(view)),
    ),
    element(
      "div",
      { className: "row replace" },
      replacement,
      button("Replace", "Replace this match (Enter)", () => replaceNext(view)),
      button("Replace all", "Replace every match in the file", () => replaceAll(view)),
    ),
  );
  dom.dataset.find = "";
  field.oninput = commit;
  replacement.oninput = commit;
  dom.onkeydown = (e) => {
    const name = switchFor(e);
    if (name) toggle(name);
    else if (e.key === "Enter" && e.target === field) (e.shiftKey ? findPrevious : findNext)(view);
    else if (e.key === "Enter" && e.target === replacement) replaceNext(view);
    else if (!runScopeHandlers(view, e, "search-panel")) return;
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    dom,
    top: true,
    mount() {
      field.focus();
      field.select();
      tally();
    },
    update(update: ViewUpdate) {
      const next = getSearchQuery(update.state);
      const changed = !next.eq(query);
      if (changed) {
        // Set from outside: ⌘F again with other text selected.
        query = next;
        field.value = next.search;
        replacement.value = next.replace;
      }
      if (changed || update.docChanged || update.selectionSet) tally();
    },
  };
}

export const findInFile = search({ top: true, createPanel: findBar });
