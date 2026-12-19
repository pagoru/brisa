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
  const root = element("div", "", "cm-type-info registry-card");
  const head = element("div", "", "head");
  head.append(element("span", hit.kind === "class" ? "C" : "ƒ", "ic fn"), element("span", hit.name, "name"), element("span", hit.kind, "badge"));
  head.append(element("span", `${hit.id} · v${hit.version}`, "counter"));
  root.append(head);
  const when = ago(hit.updated);
  root.append(element("div", [`Scope @${hit.scope}`, hit.repo && `GitHub ${hit.repo}`, when && `updated ${when}`].filter(Boolean).join(" · "), "meta"));
  const chips = element("div", "", "chips");
  for (const runtime of RUNTIMES) chips.append(element("span", runtime, hit.compat[runtime] ? "chip" : "chip off"));
  if (hit.score !== null) chips.append(element("span", `score ${hit.score}%`, "chip"));
  root.append(chips);
  if (hit.signature) root.append(element("pre", hit.signature, "signature"));
  const docs = element("div", "", "docs");
  const text = [hit.description, hit.doc].filter(Boolean).join(" ");
  if (text) docs.append(element("p", text));
  const sec = element("div", "", "sec");
  sec.append(element("h5", `Adds to ${config}`), element("pre", `"${hit.id}": "${hit.value}"`, "add"));
  docs.append(sec);
  docs.append(element("div", `and inserts: import { ${hit.name} } from "${hit.specifier}";`, "foot"));
  root.append(docs);
  const actions = element("div", "", "actions");
  const add = element("button", "Add import", "primary");
  add.dataset.act = "add";
  const back = element("button", "Back", "ghost");
  back.dataset.act = "back";
  const link = element("a", `Open on ${hit.link.includes("npmjs") ? "npmjs.com" : "jsr.io"} ↗`);
  (link as HTMLAnchorElement).href = hit.link;
  (link as HTMLAnchorElement).target = "_blank";
  actions.append(add, back, link);
  root.append(actions);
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
  /** Whether a pause in typing asks too, and not only Ctrl+Space. Read at each request. */
  onTyping: () => boolean;
};

/** Typing this long a pause, and a word this long, ask for packages without Ctrl+Space. */
export const TYPING_PAUSE_MS = 450;
export const TYPING_MIN_LETTERS = 3;

/** Waits for `ms`, or until the editor moves on (the next key press aborts the request). */
const pause = (context: CompletionContext, ms: number) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    context.addEventListener("abort", () => {
      clearTimeout(timer);
      done();
    });
  });

/** The registries searched, each on its own so each shows its own progress. Add npm here later. */
export const REGISTRIES = [
  { id: "std", label: "@std", heading: "Search: Deno standard library (jsr.io)", rank: 2 },
  { id: "jsr", label: "JSR", heading: "Search: JSR packages (jsr.io)", rank: 3 },
] as const;

/** What the status tooltip shows for each registry. */
export type Progress = "searching" | "done" | "failed";
export type Status = { query: string; progress: Record<string, { state: Progress; count: number; error?: string }> };
export const STATUS_EVENT = "brisa:registry-status";
const publish = (status: Status | null) => window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));

/**
 * Rows of packages that export the word before the cursor, one source per registry. Asked only on Ctrl+Space, never
 * while typing, and always when it is: a name from the file, or one the project imports, is not looked up, but any
 * other name is, even if the language service would import it by itself.
 */
export function registrySources({ root, path, allowed, onTyping }: Options): CompletionSource[] {
  /** The lookup of the current word, shared by the sources so the config is read once and the status is one. */
  let current: { query: string; config: Promise<string | null>; status: Status } | null = null;
  const start = (query: string) => {
    if (current?.query === query) return current;
    const status: Status = { query, progress: Object.fromEntries(REGISTRIES.map((r) => [r.id, { state: "searching" as Progress, count: 0 }])) };
    // The folder is read again for each new word, as a deno.json may have been added.
    current = { query, config: registryConfig(root, path).catch(() => null), status };
    return current;
  };
  return REGISTRIES.map((registry): CompletionSource => async (context: CompletionContext) => {
    // Ctrl+Space always asks. While typing, only when the setting says so, after a pause, for a longer word.
    if (!allowed() || (!context.explicit && !onTyping())) return null;
    const word = context.matchBefore(/[\w$]*/);
    if (!word || word.to - word.from < (context.explicit ? 2 : TYPING_MIN_LETTERS)) return null;
    const query = context.state.sliceDoc(word.from, word.to);
    if (!context.explicit) {
      await pause(context, TYPING_PAUSE_MS);
      if (context.aborted) return null;
    }
    const lookup = start(query);
    const mine = lookup.status.progress[registry.id];
    mine.state = "searching";
    mine.count = 0;
    mine.error = undefined;
    // Not in this turn: the editor is still updating, and a source runs inside that update.
    await Promise.resolve();
    publish({ ...lookup.status });
    // A package is added to the nearest deno.json, which in a monorepo is not always the project's own.
    const config = await lookup.config;
    if (!config) {
      mine.state = "failed";
      mine.error = "No deno.json governs this file, so nothing can be added.";
      publish({ ...lookup.status });
      return null;
    }
    let hits: RegistryHit[] = [];
    try {
      hits = await track(`Searching ${registry.label} on jsr.io for ${query}`, () => registrySearch(registry.id, query), { key: `registry-${registry.id}`, detail: query });
      mine.state = "done";
      mine.count = hits.length;
    } catch (error) {
      // Offline or refused: shown in the status and the background task; the rest of the list stays.
      mine.state = "failed";
      mine.error = String(error);
    }
    publish({ ...lookup.status });
    if (context.aborted || hits.length === 0) return null;
    return {
      from: word.from,
      options: hits.map((hit, i): Option => ({
        label: hit.name,
        kind: "search",
        badge: registry.label,
        detail: `\u2002${hit.kind}`,
        returns: hit.specifier,
        // Own headings, so it reads as a search of an outside registry, below what the project already offers.
        section: { name: registry.heading, rank: registry.rank },
        boost: -i,
        info: () => card(hit, config),
        apply: adding(root, path, hit),
      })),
    };
  });
}
