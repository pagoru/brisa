/** Completion rows from the standard library and JSR for names the project does not import yet (docs/registry-completion.md). */
import type { Completion, CompletionContext, CompletionSource } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { registryApply, registryCancel, registryConfig, registryInstall, registrySearch, type RegistryConfig, type RegistryHit } from "../backend";
import { dismissTask, startTask, track } from "../background";
import { ask } from "../dialog";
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
export function card(hit: RegistryHit, config = "deno.json", kind: "deno" | "node" = "deno"): HTMLElement {
  const npm = hit.source === "npm";
  const root = element("div", "", "cm-type-info registry-card");
  const head = element("div", "", "head");
  head.append(element("span", npm ? "P" : hit.kind === "class" ? "C" : "ƒ", "ic fn"), element("span", hit.name, "name"), element("span", hit.kind, "badge"));
  head.append(element("span", `${hit.id} · v${hit.version}`, "counter"));
  root.append(head);
  const when = ago(hit.updated);
  root.append(element("div", [hit.scope && `Scope @${hit.scope}`, hit.repo && `GitHub ${hit.repo}`, when && `updated ${when}`].filter(Boolean).join(" · "), "meta"));
  const chips = element("div", "", "chips");
  // npm does not say where a package runs.
  if (!npm) for (const runtime of RUNTIMES) chips.append(element("span", runtime, hit.compat[runtime] ? "chip" : "chip off"));
  if (hit.score !== null) chips.append(element("span", `${npm ? "quality " : "score "}${hit.score}%`, "chip"));
  root.append(chips);
  if (hit.signature) root.append(element("pre", hit.signature, "signature"));
  const docs = element("div", "", "docs");
  const text = [hit.description, hit.doc].filter(Boolean).join(" ");
  if (text) docs.append(element("p", text));
  const node = npm && kind === "node";
  const sec = element("div", "", "sec");
  sec.append(element("h5", `Adds to ${node ? "dependencies of" : "imports of"} ${config}`), element("pre", `"${hit.id}": "${node ? hit.range : hit.value}"`, "add"));
  docs.append(sec);
  const line = npm ? `import ${hit.name} from "${hit.specifier}";` : `import { ${hit.name} } from "${hit.specifier}";`;
  docs.append(element("div", `and inserts: ${line}`, "foot"));
  if (node) docs.append(element("div", "then asks to install it with the project's package manager", "foot"));
  root.append(docs);
  const actions = element("div", "", "actions");
  const add = element("button", "Add import", "primary");
  add.dataset.act = "add";
  const back = element("button", "Back", "ghost");
  back.dataset.act = "back";
  const link = element("a", `Open on ${npm ? "npmjs.com" : "jsr.io"} ↗`);
  (link as HTMLAnchorElement).href = hit.link;
  (link as HTMLAnchorElement).target = "_blank";
  actions.append(add, back, link);
  root.append(actions);
  return root;
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Whether a word is already something the project has: declared or imported in the file, or the name of a package
 * the config lists (`known`: `deno.json` imports, `package.json` dependencies). Such words are never searched online.
 */
export function isKnown(doc: string, word: string, known: string[] = []): boolean {
  if (!word) return false;
  const w = word.replace(/\$/g, "\\$");
  const name = squash(word);
  if (known.some((k) => squash(k) === name || squash(k.split("/").pop() ?? "") === name)) return true;
  const declared = new RegExp(`\\b(?:function\\*?|class|interface|type|enum|namespace|const|let|var)\\s+${w}(?![\\w$])`);
  const destructured = new RegExp(`\\b(?:const|let|var)\\s*[\\[{][^=;]*?(?<![\\w$])${w}(?![\\w$])[^=;]*?[\\]}]\\s*=`);
  const parameter = new RegExp(`\\(([^()]*?)(?<![\\w$.])${w}(?![\\w$])[^()]*\\)\\s*(?:=>|\\{|:)`);
  if (declared.test(doc) || destructured.test(doc) || parameter.test(doc)) return true;
  const imports = /\bimport\s+(?:type\s+)?([^'"`;]*?)\s*from\s*['"]/g;
  for (const match of doc.matchAll(imports)) {
    if (new RegExp(`(?<![\\w$])${w}(?![\\w$])`).test(match[1])) return true;
  }
  return false;
}

/**
 * Whether the word that ends `before` stands alone as a value, like `ex` in `const d = ex` or `cons` on its own line.
 * Never after a member access (`console.log`), or where a name is declared (`const a`, `function f`, `class C`).
 */
export function isBareIdentifier(before: string): boolean {
  const text = before.trimEnd();
  if (/[.@#\\'"`]$/.test(text)) return false;
  return !/(?<![\w$.])(?:const|let|var|function|class|interface|type|enum|namespace|import|as|new|extends|implements)$/.test(text);
}

/** Tells the type service to fetch a package's types now, ahead of other work. `spec` is empty when they are already installed. */
const prepareTypes = (root: string, path: string, spec: string) =>
  window.dispatchEvent(new CustomEvent("brisa:prepare-types", { detail: { root, path, spec } }));

/** Takes the name, then adds the package to the config and the import to the file. Nothing changes if no config governs the file. */
const adding = (root: string, path: string, hit: RegistryHit, kind: "deno" | "node") => (view: EditorView, _: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from, to, insert: hit.name },
    selection: { anchor: from + hit.name.length },
    userEvent: "input.complete",
  });
  const content = view.state.doc.toString();
  // A failure shows as a background task, with what to do.
  track("Adding a package", () => registryApply(root, path, content, hit), { detail: hit.id }).then(
    async ({ edit, install }) => {
      // Typing on in the meantime would move what the edit points at.
      if (edit && view.state.doc.toString() === content) view.dispatch({ changes: { from: edit.at, insert: edit.text }, userEvent: "input.complete" });
      // A Deno config names where the types come from, so they can be fetched right away.
      if (install === null) prepareTypes(root, path, kind === "deno" ? hit.value : "");
      if (install === null) return;
      const where = install ? `${install}/package.json` : "package.json";
      const yes = await ask(`${hit.id} was added to ${where}. Install it now with the project's package manager? It runs with the Node pinned in brisa.json.`, {
        title: "Install package",
        okLabel: "Install",
      });
      // Once installed, node_modules holds the types: the service reads them before anything else.
      if (yes) track("Installing packages", () => registryInstall(root, install), { detail: hit.id, key: "registry-install" }).then(() => prepareTypes(root, path, ""), () => {});
    },
    () => {},
  );
};

type Options = {
  root: string;
  /** The open file, to find the `deno.json` that governs it. */
  path: string;
  /** Whether the lookup of a registry (`std`, `jsr`, `npm`) is turned on, and the file is not for the web. Read at each request. */
  allowed: (registry: string) => boolean;
  /** Whether a pause in typing asks too, and not only Ctrl+Space. Read at each request. */
  onTyping: () => boolean;
  /** How long to wait after typing stops, in milliseconds. Read at each request. */
  delay?: () => number;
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

/** The registries searched, each on its own so each shows its own progress. `kinds`: in which projects it applies. */
export const REGISTRIES = [
  { id: "std", label: "@std", host: "jsr.io", heading: "Search: Deno standard library (jsr.io)", rank: 3, kinds: ["deno"] },
  { id: "jsr", label: "JSR", host: "jsr.io", heading: "Search: JSR packages (jsr.io)", rank: 4, kinds: ["deno"] },
  { id: "npm", label: "npm", host: "npmjs.com", heading: "Search: npm packages (npmjs.com)", rank: 5, kinds: ["deno", "node"] },
] as const;

/** What the status tooltip shows for each registry. */
export type Progress = "searching" | "done" | "failed" | "cancelled";
export type Status = { query: string; progress: Record<string, { state: Progress; count: number; error?: string }> };
export const STATUS_EVENT = "brisa:registry-status";
const publish = (status: Status | null) => window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));

/** Numbers the searches, so the one that is given up can be told to stop. */
let searches = 0;

/**
 * Rows of packages that export the word before the cursor, one source per registry. Asked on Ctrl+Space, and after
 * a pause in typing unless the setting says otherwise. A name from the file, or one the project already lists, is
 * not looked up. A search is given up, its request too, when the popup closes or the word changes.
 */
export function registrySources({ root, path, allowed, onTyping, delay }: Options): CompletionSource[] {
  /** The lookup of the current word, shared by the sources so the config is read once and the status is one. */
  let current: { query: string; config: Promise<RegistryConfig | null>; status: Status } | null = null;
  const start = (query: string) => {
    if (current?.query === query) return current;
    // The folder is read again for each new word, as a config may have been added.
    current = { query, config: registryConfig(root, path).catch(() => null), status: { query, progress: {} } };
    return current;
  };
  return REGISTRIES.map((registry): CompletionSource => async (context: CompletionContext) => {
    // Ctrl+Space always asks. While typing, only when the setting says so, after a pause, for a longer word.
    if (!allowed(registry.id) || (!context.explicit && !onTyping())) return null;
    const word = context.matchBefore(/[\w$]*/);
    if (!word || word.to - word.from < (context.explicit ? 2 : TYPING_MIN_LETTERS)) return null;
    if (!isBareIdentifier(context.state.sliceDoc(Math.max(0, word.from - 200), word.from))) return null;
    const query = context.state.sliceDoc(word.from, word.to);
    if (!context.explicit) {
      await pause(context, delay?.() ?? TYPING_PAUSE_MS);
      if (context.aborted) return null;
    }
    const lookup = start(query);
    // Not in this turn: the editor is still updating, and a source runs inside that update.
    await Promise.resolve();
    // Packages are added to the nearest config, which in a monorepo is not always the project's own.
    const config = await lookup.config;
    if (context.aborted) return null;
    const mine = (lookup.status.progress[registry.id] ??= { state: "searching", count: 0 });
    mine.state = "searching";
    mine.count = 0;
    mine.error = undefined;
    if (!config) {
      mine.state = "failed";
      mine.error = "No deno.json or package.json governs this file, so nothing can be added.";
      publish({ ...lookup.status });
      return null;
    }
    // Other kind of project (JSR needs a deno.json), or a name the project has: nothing to look up.
    if (!(registry.kinds as readonly string[]).includes(config.kind) || isKnown(context.state.doc.toString(), query, config.known)) {
      delete lookup.status.progress[registry.id];
      return null;
    }
    publish({ ...lookup.status });
    const id = ++searches;
    const task = startTask(`Searching ${registry.label} on ${registry.host} for ${query}`, { key: `registry-${registry.id}`, detail: query });
    // The popup closed or the word changed: the request stops, and nothing is left spinning.
    context.addEventListener("abort", () => {
      if (mine.state !== "searching") return;
      mine.state = "cancelled";
      registryCancel(id);
      task.done();
      dismissTask(task.id);
      publish({ ...lookup.status });
    });
    let hits: RegistryHit[] = [];
    try {
      hits = await registrySearch(id, registry.id, query);
      if ((mine.state as Progress) === "cancelled") return null;
      task.done();
      mine.state = "done";
      mine.count = hits.length;
    } catch (error) {
      if ((mine.state as Progress) === "cancelled") return null;
      // Offline, refused or too slow: shown in the status and the background task; the rest of the list stays.
      task.fail(error);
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
        detail: `\u2002${hit.source === "npm" ? hit.id : hit.kind}`,
        returns: hit.source === "npm" ? `npm ${hit.version}` : hit.specifier,
        // Own headings, so it reads as a search of an outside registry, below what the project already offers.
        section: { name: registry.heading, rank: registry.rank },
        boost: -i,
        info: () => card(hit, config.path, config.kind),
        apply: adding(root, path, hit, config.kind),
      })),
    };
  });
}
