/** Completion rows from the standard library and JSR for names the project does not import yet (docs/registry-completion.md). */
import type { Completion, CompletionContext, CompletionSource } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { registryApply, registryConfig, registrySearch, type RegistryHit } from "../backend";
import { track } from "../background";
import type { Option } from "./completion";

const element = (tag: string, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};

const RUNTIMES = ["deno", "node", "bun", "browser", "workerd"] as const;

/** How long ago an ISO date was, in a few words. */
export function ago(iso: string, now = Date.now()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const days = Math.floor((now - time) / 86_400_000);
  if (days < 1) return "today";
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

/** The card beside the list: what the package is, and exactly what accepting changes. Nothing is written before that. */
export function card(hit: RegistryHit, config = "deno.json"): HTMLElement {
  const root = element("div", "", "registry-card");
  root.append(element("div", `Search result from jsr.io: not in your project yet`, "search"));
  const title = element("h3", hit.id);
  title.append(element("span", `v${hit.version}`, "version"));
  root.append(title);
  const when = ago(hit.updated);
  root.append(element("div", [`Scope @${hit.scope}`, hit.repo && `GitHub ${hit.repo}`, when && `updated ${when}`].filter(Boolean).join(" · "), "meta"));
  if (hit.description) root.append(element("div", hit.description));
  const chips = element("div", "", "chips");
  for (const runtime of RUNTIMES) chips.append(element("span", runtime, hit.compat[runtime] ? "chip" : "chip off"));
  if (hit.score !== null) chips.append(element("span", `score ${hit.score}%`, "chip"));
  root.append(chips);
  if (hit.signature) root.append(element("pre", hit.signature));
  if (hit.doc) root.append(element("div", hit.doc, "doc"));
  root.append(element("div", `Enter adds to the imports of ${config}:`, "label"));
  root.append(element("pre", `"${hit.id}": "${hit.value}"`, "add"));
  root.append(element("div", `and inserts: import { ${hit.name} } from "${hit.specifier}";`, "foot"));
  root.append(element("div", hit.link, "foot"));
  return root;
}

/** Takes the name, then adds the package to `deno.json` and the import to the file. Nothing changes if the project has no `deno.json`. */
const adding = (root: string, path: string, hit: RegistryHit) => (view: EditorView, _: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from, to, insert: hit.name },
    selection: { anchor: from + hit.name.length },
    userEvent: "input.complete",
  });
  const content = view.state.doc.toString();
  // A failure shows as a background task, with what to do.
  track("Adding a package", () => registryApply(root, path, content, hit), { detail: hit.id }).then(
    (edit) => {
      // Typing on in the meantime would move what the edit points at.
      if (edit && view.state.doc.toString() === content) view.dispatch({ changes: { from: edit.at, insert: edit.text }, userEvent: "input.complete" });
    },
    () => {},
  );
};

type Options = {
  root: string;
  /** The open file, to find the `deno.json` that governs it. */
  path: string;
  /** Whether the lookup is turned on, and the file is Deno's. Read at each request. */
  allowed: () => boolean;
};

/** Rows of packages that export the word before the cursor. Asked only on Ctrl+Space, never while typing. */
export function registrySource({ root, path, allowed }: Options): CompletionSource {
  return async (context: CompletionContext) => {
    if (!context.explicit || !allowed()) return null;
    const word = context.matchBefore(/[\w$]*/);
    if (!word || word.to - word.from < 2) return null;
    const query = context.state.sliceDoc(word.from, word.to);
    // A package is added to the nearest deno.json, which in a monorepo is not always the project's own.
    const config = await registryConfig(root, path).catch(() => null);
    if (!config) return null;
    // The first lookup reads the standard library from jsr.io, which takes a while; the task says so. Failures, such as
    // being offline, show there and leave the rest of the list as it is.
    const hits = await track(`Searching jsr.io for ${query}`, () => registrySearch(query), { key: "registry-search", detail: "Deno standard library and JSR" }).catch(() => [] as RegistryHit[]);
    if (context.aborted || hits.length === 0) return null;
    return {
      from: word.from,
      options: hits.map((hit, i): Option => ({
        label: hit.name,
        kind: "search",
        detail: hit.kind,
        returns: hit.specifier,
        // Own headings, so it reads as a search of an outside registry, below what the project already offers.
        section: hit.source === "std" ? { name: "Search: Deno standard library (jsr.io)", rank: 1 } : { name: "Search: JSR packages (jsr.io)", rank: 2 },
        boost: -i,
        info: () => card(hit, config),
        apply: adding(root, path, hit),
      })),
    };
  };
}
