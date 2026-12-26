/** Ctrl+Space on an import whose library is not installed: finds it by its name, shows it, and installs it (docs/missing-library.md). */
import { closeCompletion, startCompletion, type CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { forEachDiagnostic, type Action } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { registryAdd, registryCancel, registryLookup, type Library, type Lookup } from "../backend";
import { track } from "../background";
import type { Option } from "./completion";
import { ago, downloads, nextSearch, prepareTypes, STATUS_EVENT, type Status } from "./registry";

/** An import that names a library TypeScript cannot find. `from` and `to` are inside the quotes. */
export type Missing = { from: number; to: number; specifier: string; names: string[] };

/** How TypeScript's error for an import that leads nowhere starts, whatever its code. */
const MESSAGE = "Cannot find module";

/** `@scope/name` of `@scope/name/sub`. A path, an alias such as `@/x`, a URL or a built-in module has none. */
export const packageOf = (specifier: string) => /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?=\/|$)/i.exec(specifier)?.[0] ?? null;

/** The names in `import a, { b as c, type D } from`, as the library exports them. */
export const importedNames = (clause: string) =>
  (/\{([^}]*)\}/.exec(clause)?.[1] ?? "").split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean);

/** The import statement that ends at the quote of its specifier. */
export const clauseBefore = (text: string) => /\b(?:import|export)\b[^;'"`]*$/.exec(text)?.[0] ?? "";

/** The missing library of the import that the cursor is in, anywhere from `import` to the closing quote. */
export function missingAt(state: EditorState, pos: number): Missing | null {
  let found: Missing | null = null;
  forEachDiagnostic(state, (d, from, to) => {
    if (found || pos > to || !d.message.startsWith(MESSAGE)) return;
    const specifier = state.sliceDoc(from + 1, to - 1);
    if (!packageOf(specifier)) return;
    const clause = clauseBefore(state.sliceDoc(Math.max(0, from - 2000), from));
    if (pos >= from - clause.length) found = { from: from + 1, to: to - 1, specifier, names: importedNames(clause) };
  });
  return found;
}

/** The quick fix on the error: opens the list of Ctrl+Space, so what is installed is always seen first. */
export function installFix(message: string): Action[] | undefined {
  const specifier = message.startsWith(MESSAGE) ? /'([^']+)'/.exec(message)?.[1] : undefined;
  const name = specifier && packageOf(specifier);
  if (!name) return;
  return [{
    name: `Install ${name}…`,
    apply: (view, from) => {
      view.focus();
      view.dispatch({ selection: { anchor: from + 1 + specifier.length }, scrollIntoView: true });
      setTimeout(() => startCompletion(view));
    },
  }];
}

const el = (tag: string, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });

/** What the library is, and exactly what installing it changes. */
function card(library: Library, lookup: Lookup, missing: Missing): HTMLElement {
  const root = el("div", "cm-type-info registry-card");
  const head = el("div", "head");
  head.append(el("span", "ic fn", "P"), el("span", "name", library.id), el("span", "badge", library.source));
  // A listed library is installed in the version its config asks for.
  if (!lookup.listed) head.append(el("span", "counter", `v${library.version}`));
  root.append(head);
  const when = ago(library.updated);
  root.append(el("div", "meta", [library.repo && `GitHub ${library.repo}`, when && `updated ${when}`].filter(Boolean).join(" · ")));
  const chips = el("div", "chips");
  for (const name of library.exports) chips.append(el("span", "chip", `✓ exports ${name}`));
  if (library.weekly) chips.append(el("span", "chip", downloads(library.weekly)));
  if (chips.childElementCount) root.append(chips);
  if (library.signature) root.append(el("pre", "signature", library.signature));
  const docs = el("div", "docs");
  if (library.description) docs.append(el("p", "", library.description));
  const add = (title: string, text: string) => {
    const section = el("div", "sec");
    section.append(el("h5", "", title), el("pre", "add", text));
    docs.append(section);
  };
  if (!lookup.listed) {
    add(`Adds to ${lookup.kind === "node" ? "dependencies" : "imports"} of ${lookup.config}`, `"${library.key}": "${library.value}"`);
    if (library.types) add("And its types to devDependencies", `"${library.types.id}": "${library.types.value}"`);
  }
  const name = packageOf(missing.specifier)!;
  if (library.key !== name) add("Corrects the import", `"${missing.specifier}" → "${library.key}${missing.specifier.slice(name.length)}"`);
  if (lookup.run) docs.append(el("div", "foot", `Then runs ${lookup.run}`));
  root.append(docs);
  const actions = el("div", "actions");
  const install = el("button", "primary", "Install");
  install.dataset.act = "add";
  const close = el("button", "ghost", "Close");
  close.dataset.act = "back";
  actions.append(install, close, Object.assign(el("a", "", `Open on ${library.source === "npm" ? "npmjs.com" : "jsr.io"} ↗`), { href: library.link, target: "_blank" }));
  root.append(actions);
  return root;
}

const installing = (root: string, path: string, library: Library, lookup: Lookup, missing: Missing) => (view: EditorView) => {
  closeCompletion(view);
  const name = packageOf(missing.specifier)!;
  // Only another name changes the file, and only while the import is still where it was.
  if (library.key !== name && view.state.sliceDoc(missing.from, missing.to) === missing.specifier) {
    view.dispatch({ changes: { from: missing.from, to: missing.from + name.length, insert: library.key }, userEvent: "input.complete" });
  }
  // A failure shows as a background task, with what the package manager said.
  track("Installing a library", () => registryAdd(root, path, library), { detail: library.id, key: `install-${library.id}` }).then(
    // Deno fetches what its config names; in a Node project the install has already put it in node_modules.
    () => prepareTypes(root, path, lookup.kind === "deno" && !lookup.listed ? library.value : ""),
    () => {},
  );
};

const publish = (query: string, missing: Status["progress"][string]) =>
  window.dispatchEvent(new CustomEvent<Status>(STATUS_EVENT, { detail: { query, progress: { missing } } }));

type Options = {
  root: string;
  path: string;
  /** Whether `jsr` or `npm` may be asked. */
  allowed: (registry: "jsr" | "npm") => boolean;
};

const BADGE = { std: "@std", jsr: "JSR", npm: "npm" };

/** The rows for an import whose library is not installed. Asked only on Ctrl+Space, never while typing. */
export function missingSource({ root, path, allowed }: Options): CompletionSource {
  /** The import whose similar libraries were asked for, by the row that asks for them. */
  let widened = "";
  return async (context: CompletionContext) => {
    const jsr = allowed("jsr"), npm = allowed("npm");
    if (!context.explicit || !(jsr || npm)) return null;
    const missing = missingAt(context.state, context.pos);
    if (!missing) return null;
    const { specifier, names } = missing;
    const wide = widened === specifier;
    widened = "";
    // Not in this turn: the editor is still updating, and a source runs inside that update.
    await Promise.resolve();
    const id = nextSearch();
    let over = false;
    context.addEventListener("abort", () => {
      if (!over) registryCancel(id);
    });
    publish(specifier, { state: "searching", count: 0 });
    let lookup: Lookup | undefined;
    let error = "";
    try {
      lookup = await registryLookup({ id, root, file: path, specifier, names, wide, jsr, npm });
    } catch (e) {
      error = String(e);
    }
    over = true;
    if (context.aborted) return null;
    const count = lookup ? lookup.exact.length + lookup.similar.length : 0;
    publish(specifier, { state: lookup ? "done" : "failed", count, error: error || undefined });
    if (lookup?.installed) return null;
    const options: Option[] = [];
    /** A row that only says something. */
    const say = (label: string, why: string) =>
      options.push({ label, section: { name: "Not installed", rank: -2 }, info: () => el("div", "cm-type-info docs", why), apply: closeCompletion });
    if (!lookup) say("The library could not be looked up", error);
    else if (!count) say(`No library is named ${packageOf(specifier)}`, "Nothing on the registries has this name or one close to it.");
    else {
      const { exact, similar, listed, config } = lookup;
      const row = (library: Library, section: { name: string; rank: number }, note = ""): Option => ({
        label: library.id,
        badge: BADGE[library.source],
        detail: note,
        returns: listed ? "" : library.version,
        section,
        info: () => card(library, lookup, missing),
        apply: installing(root, path, library, lookup, missing),
      });
      const own = { name: listed ? `In ${config}, not installed` : "Not installed", rank: -2 };
      options.push(...exact.map((library, i) => row(library, own, exact.length > 1 && i === 0 ? "recommended" : "")));
      options.push(...similar.map((library) => row(library, { name: exact.length ? "Similar libraries" : "No library has this name. Did you mean", rank: -1 })));
      if (exact.length && !listed && !wide) {
        options.push({
          label: "Search similar libraries",
          kind: "search",
          section: { name: "More", rank: 0 },
          apply: (view: EditorView) => {
            widened = specifier;
            closeCompletion(view);
            setTimeout(() => startCompletion(view));
          },
        });
      }
    }
    return { from: context.pos, options, filter: false };
  };
}
