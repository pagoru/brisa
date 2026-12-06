/** Editor side of the TypeScript service: errors, hover, completion and go to definition. */
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, ViewPlugin } from "@codemirror/view";
import { sendTypes, startTypes } from "../backend";

export type Location = { path: string; line: number; column: number };

export const isTypeScript = (path: string) => /\.([mc]?[tj]s|[tj]sx)$/.test(path);

type Reply = { id: number; result?: any; error?: string };
const waiting = new Map<number, (reply: Reply) => void>();
let nextId = 0;
let started: Promise<void> = Promise.resolve();

/** Config or source files changed on disk: rescan the scopes once, then every editor checks again. */
let timer: number | undefined;
window.addEventListener("brisa:fs", () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    call("refresh").then(() => window.dispatchEvent(new Event("brisa:types")), () => {});
  }, 1000);
});

const recheck = StateEffect.define<null>();

export function startTypeScript(root: string) {
  waiting.clear();
  started = startTypes(root, (line) => {
    const reply: Reply = JSON.parse(line);
    waiting.get(reply.id)?.(reply);
    waiting.delete(reply.id);
  });
  return started;
}

async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  await started;
  const id = ++nextId;
  const reply = new Promise<Reply>((done) => waiting.set(id, done));
  await sendTypes(JSON.stringify({ id, method, path: "", ...params }));
  const { result, error } = await reply;
  if (error) throw new Error(error);
  return result;
}

export const closeTypes = (path: string) => {
  if (isTypeScript(path)) call("close", { path }).catch(() => {});
};

type Options = { path: string; onNavigate: (to: Location) => void; onEnvironment: (env: string) => void };

export function typeScript({ path, onNavigate, onEnvironment }: Options) {
  const ask = <T>(view: EditorView, method: string, offset?: number) =>
    call<T>(method, { path, content: view.state.doc.toString(), offset });

  const diagnostics = linter(
    async (view) => {
      type Found = { from: number; to: number; error: boolean; message: string };
      const result = await ask<{ env: string; diagnostics: Found[] }>(view, "diagnostics");
      onEnvironment(result.env);
      const end = view.state.doc.length;
      return result.diagnostics.map<Diagnostic>((d) => ({
        from: Math.min(d.from, end),
        to: Math.min(d.to, end),
        severity: d.error ? "error" : "warning",
        message: d.message,
      }));
    },
    {
      delay: 400,
      needsRefresh: (update) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck))),
    },
  );

  const refresh = ViewPlugin.define((view) => {
    const changed = () => view.dispatch({ effects: recheck.of(null) });
    window.addEventListener("brisa:types", changed);
    return { destroy: () => window.removeEventListener("brisa:types", changed) };
  });

  const complete = async (context: CompletionContext) => {
    const word = context.matchBefore(/[\w$]*/)!;
    const afterDot = context.matchBefore(/\.[\w$]*/);
    if (!context.explicit && !afterDot && word.from === word.to) return null;
    const content = context.state.doc.toString();
    const entries = await call<{ label: string; kind: string }[] | null>("complete", { path, content, offset: context.pos });
    if (!entries) return null;
    return {
      from: word.from,
      options: entries.map((e) => ({ label: e.label, type: e.kind === "const" || e.kind === "let" ? "variable" : e.kind })),
    };
  };

  const hover = hoverTooltip(async (view, offset) => {
    const info = await ask<{ from: number; to: number; code: string; docs: string } | null>(view, "hover", offset);
    if (!info) return null;
    return {
      pos: info.from,
      end: info.to,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-type-info";
        dom.appendChild(document.createElement("code")).textContent = info.code;
        if (info.docs) dom.appendChild(document.createElement("p")).textContent = info.docs;
        return { dom };
      },
    };
  });

  const definition = (view: EditorView, offset: number) => {
    ask<Location | null>(view, "definition", offset).then((to) => to && onNavigate(to), () => {});
    return true;
  };

  return [
    diagnostics,
    refresh,
    autocompletion({ override: [complete] }),
    hover,
    keymap.of([{ key: "Mod-b", run: (view) => definition(view, view.state.selection.main.head) }]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        const offset = event.metaKey ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
        if (offset === null) return false;
        event.preventDefault();
        return definition(view, offset);
      },
    }),
  ];
}
