/** Ctrl+Space on an import whose library is not installed: finds it by its exact name, shows it, and installs it. */
import { closeCompletion, startCompletion, type CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { forEachDiagnostic, type Action } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { registryAdd, registryLookup, type LibraryHit, type Lookup } from "../backend";
import { track } from "../background";
import type { Option } from "./completion";
import { ago, STATUS_EVENT, type Status } from "./registry";

/** An import that names a library TypeScript cannot find. `from` and `to` are inside the quotes. */
export type Missing = { from: number; to: number; specifier: string; names: string[] };

/** A path of the project, an alias of a bundler or a built-in module is not something to install. */
export const isLibrary = (specifier: string) => /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/.*)?$/i.test(specifier);

/** The names in `import a, { b as c, type D } from`, as the library exports them. */
export const importedNames = (clause: string) =>
  [...(/\{([^}]*)\}/.exec(clause)?.[1] ?? "").split(",")].map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean);

/** The missing library of the import the cursor is in: anywhere from `import` to the closing quote. */
export function missingAt(state: EditorState, pos: number): Missing | null {
  const doc = state.doc.toString();
  let found: Missing | null = null;
  forEachDiagnostic(state, (d, from, to) => {
    if (found || !d.message.startsWith("Cannot find module")) return;
    const specifier = doc.slice(from + 1, to - 1);
    if (!isLibrary(specifier)) return;
    const clause = /\b(?:import|export)\b[^;'"`]*$/.exec(doc.slice(Math.max(0, from - 2000), from))?.[0] ?? "";
    if (pos < from - clause.length || pos > to) return;
    found = { from: from + 1, to: to - 1, specifier, names: importedNames(clause) };
  });
  return found;
}

/** The quick fix on the error: the same list as Ctrl+Space, so what is installed is always seen first. */
export const installFix = (message: string): Action[] | undefined => {
  const name = /^Cannot find module '([^']+)'/.exec(message)?.[1];
  if (!name || !isLibrary(name)) return;
  return [{
    name: `Install ${name}…`,
    apply: (view, from) => {
      view.focus();
      view.dispatch({ selection: { anchor: from + 1 + name.length }, scrollIntoView: true });
      setTimeout(() => startCompletion(view));
    },
  }];
};

const el = (tag: string, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });

const compact = (n: number) => Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function card(hit: LibraryHit, lookup: Lookup, missing: Missing): HTMLElement {
  const root = el("div", "cm-type-info registry-card");
  const head = el("div", "head");
  head.append(el("span", "ic fn", "P"), el("span", "name", hit.id), el("span", "badge", hit.source), el("span", "counter", `v${hit.version}`));
  root.append(head);
  const when = ago(hit.updated);
  root.append(el("div", "meta", [hit.repo && `GitHub ${hit.repo}`, when && `updated ${when}`].filter(Boolean).join(" · ")));
  const chips = el("div", "chips");
  for (const name of missing.names) if (hit.exports?.includes(name)) chips.append(el("span", "chip", `✓ exports ${name}`));
  if (hit.weekly) chips.append(el("span", "chip", `${compact(hit.weekly)} downloads a week`));
  if (chips.childElementCount) root.append(chips);
  if (hit.signature) root.append(el("pre", "signature", hit.signature));
  const docs = el("div", "docs");
  if (hit.description) docs.append(el("p", "", hit.description));
  const add = (title: string, text: string, className = "add") => {
    const sec = el("div", "sec");
    sec.append(el("h5", "", title), el("pre", className, text));
    docs.append(sec);
  };
  if (!lookup.listed) {
    add(`Adds to ${lookup.kind === "node" ? "dependencies of" : "imports of"} ${lookup.config}`, `"${hit.key}": "${hit.value}"`);
    if (hit.types) add("And its types to devDependencies", `"${hit.types.id}": "${hit.types.value}"`);
  }
  if (hit.key !== missing.specifier) add("Corrects the import", `from "${missing.specifier}" → "${hit.key}"`);
  if (lookup.run) docs.append(el("div", "foot", `Then runs ${lookup.run}`));
  root.append(docs);
  const actions = el("div", "actions");
  const install = el("button", "primary", "Install");
  install.dataset.act = "add";
  const back = el("button", "ghost", "Close");
  back.dataset.act = "back";
  const link = Object.assign(el("a", "", `Open on ${hit.source === "npm" ? "npmjs.com" : "jsr.io"} ↗`), { href: hit.link, target: "_blank" });
  actions.append(install, back, link);
  root.append(actions);
  return root;
}

const install = (root: string, path: string, hit: LibraryHit, lookup: Lookup, missing: Missing) => (view: EditorView) => {
  closeCompletion(view);
  // Only a corrected name changes the file: the config takes the name as the import has it.
  if (hit.key !== missing.specifier) view.dispatch({ changes: { from: missing.from, to: missing.to, insert: hit.key }, userEvent: "input.complete" });
  track("Installing a library", () => registryAdd(root, path, hit), { detail: hit.id }).then(() => window.dispatchEvent(new Event("brisa:types")), () => {});
};

const publish = (status: Status) => window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));

export function missingSource({ root, path, allowed }: { root: string; path: string; allowed: () => boolean }): CompletionSource {
  /** The library whose similar names were asked for. */
  let widened = "";
  return async (context: CompletionContext) => {
    if (!context.explicit || !allowed()) return null;
    const missing = missingAt(context.state, context.pos);
    if (!missing) return null;
    const { specifier, names } = missing;
    const wide = widened === specifier;
    widened = "";
    await Promise.resolve();
    const progress: Status["progress"] = { missing: { state: "searching", count: 0 } };
    publish({ query: specifier, progress });
    const lookup = await registryLookup(root, path, specifier, names, wide).catch((error) => ((progress.missing = { state: "failed", count: 0, error: String(error) }), null));
    if (lookup) {
      progress.missing = { state: "done", count: lookup.exact.length + lookup.similar.length };
    }
    if (context.aborted) return null;
    publish({ query: specifier, progress });
    if (!lookup) return null;
    const row = (hit: LibraryHit, section: { name: string; rank: number }, note = ""): Option => ({
      label: hit.id,
      badge: { std: "@std", jsr: "JSR", npm: "npm" }[hit.source],
      detail: note && `\u2002${note}`,
      returns: hit.version,
      section,
      info: () => card(hit, lookup, missing),
      apply: install(root, path, hit, lookup, missing),
    });
    const options = lookup.exact.map((hit, i) => row(hit, { name: lookup.listed ? `In ${lookup.config}, not installed` : "Not installed", rank: -2 }, i || lookup.exact.length < 2 ? "" : "recommended"));
    options.push(...lookup.similar.map((hit) => row(hit, { name: lookup.exact.length ? "Similar libraries" : "No library has this name. Did you mean", rank: -1 })));
    if (lookup.exact.length && !lookup.listed && !wide) {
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
    return options.length ? { from: context.pos, options, filter: false } : null;
  };
}
