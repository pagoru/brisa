/** The calls of the project, beside its entries: files of the folder `calls` where `kv` is the database that shows. */
import { type CompletionContext } from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useMemo, useRef, useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { baseActions } from "@brisa/parts/editor/keymap";
import { darcula } from "@brisa/parts/editor/theme";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { chevron } from "@brisa/parts/icons";
import { MAC } from "@brisa/parts/keys";
import { useProject } from "@brisa/parts/project";
import { setting } from "@brisa/parts/settings/store";
import { dbQueryRead, type Rows } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";
import { Grid } from "../Grid";
import { createQuery, flush, saveLater } from "../queries";
import { ask, refreshQueries, useDatabases } from "../store";
import { callsIn, kvEnd, kvRun, textOfRows, type KvAnswer, type KvInfo, type KvNode } from "./api";
import { cellOf, time, changed, folderOf } from "../krv/api";
import { fail } from "../krv/use";

const METHODS = ["get", "getMany", "list", "set", "delete", "atomic", "watch", "enqueue"];
/** Text to add at the end of a call. */
export type Added = { text: string; turn: number };

type Props = {
  id: string;
  name: string;
  project: KvInfo;
  nodes: KvNode[];
  /** The call that is open. */
  call?: string;
  added?: Added;
  onCall: (name: string) => void;
};

export function Code(p: Props) {
  const { root } = useProject();
  const { queries } = useDatabases(root);
  const folder = callsIn(root), calls = queries[folder];
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const call = calls?.find((q) => q.name === p.call) ?? calls?.[0];
  const create = () => void createQuery(folder, "", "Call", p.project.start).then((q) => p.onCall(q.name), fail);
  // The first thing added here starts the first call.
  useEffect(() => { if (calls && !calls.length && p.added) create(); }, [calls, p.added?.turn]);
  if (!calls) return <div className="db-note">Reading…</div>;
  if (!call) return <div className="db-part" data-code><div className="db-note">There are no calls yet: <button className="krv-link kd-inline" onClick={create}>start with an empty one</button>.</div></div>;
  return <Call key={call.name} {...p} call={call.name} calls={calls.map((q) => q.name)} onNew={create} />;
}

function Call({ id, name, project, nodes, call, calls, added, onCall, onNew }: Props & { call: string; calls: string[]; onNew: () => void }) {
  const { openFile, root } = useProject();
  const file = `${folderOf(project.app)}calls/${call}.ts`;
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const now = useRef({ run: () => {}, nodes });
  const [ready, setReady] = useState(false);
  const [found, setFound] = useState<KvAnswer>();
  const [tab, setTab] = useState<"table" | "json" | "log">("table");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const q = { connection: callsIn(root), schema: "", name: call };

  useEffect(() => {
    let editor: EditorView | undefined, gone = false;
    void (async () => {
      await flush(q);
      const text = await dbQueryRead(q.connection, "", call);
      if (gone) return;
      const complete = (c: CompletionContext) => {
        const method = c.matchBefore(/\bkv\.\w*$/);
        if (method) return { from: method.from + 3, options: METHODS.map((label) => ({ label, type: "method" })) };
        const key = c.matchBefore(/\bkv\.(get|set|delete)\(\[?["\w.]*$|\bprefix: \[?["\w.]*$/);
        if (key) return { from: key.from + /^(kv\.\w+\(|prefix: )/.exec(key.text)![0].length, options: now.current.nodes.map((n) => ({ label: n.prefix, type: "class", detail: `${n.count}` })) };
        return null;
      };
      editor = view.current = new EditorView({
        parent: place.current!,
        state: EditorState.create({
          doc: text,
          extensions: [
            Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (now.current.run(), true) }])),
            baseActions, basicSetup, javascript({ typescript: true }), darcula("call.ts"),
            EditorState.languageData.of(() => [{ autocomplete: complete }]),
            EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
            EditorView.updateListener.of((u) => u.docChanged && saveLater(q, u.state.doc.toString(), (e) => setError(`This call is not saved. ${said(failure(e))}`))),
          ],
        }),
      });
      setReady(true);
    })().catch((e) => setError(said(failure(e))));
    return () => {
      gone = true;
      editor?.destroy();
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!ready || !editor || !added || lastAdded === added.turn) return;
    lastAdded = added.turn;
    const { doc } = editor.state;
    // Its answer is then the one of the call.
    const at = doc.toString().trimEnd().length, insert = `${at ? "\n\n" : ""}${added.text}\n`;
    editor.dispatch({ changes: { from: at, to: doc.length, insert }, selection: { anchor: at + insert.trimEnd().length }, scrollIntoView: true });
    editor.focus();
  }, [ready, added?.turn]);

  const run = async () => {
    const text = view.current?.state.doc.toString();
    if (text === undefined || busy) return;
    setBusy(true);
    setError("");
    // On a copy there is nothing to lose.
    const free = !!project.copy || (!project.remote && (project.options.confirm ? project.options.confirm === "off" : !setting("database.kv.confirmWrites")));
    try {
      const go = (write: boolean) => ask(id, kvRun(id, call, text, write));
      const answer = await go(free).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        if (!await confirm(`This call writes, with kv.${(e as { call: string }).call}. Run it on ${project.database}?`, { title: "Database", kind: "warning", okLabel: "Run" })) throw { kind: "cancelled" };
        return go(true);
      });
      setFound(answer);
      setTab(answer.rows.length ? "table" : answer.log.length ? "log" : "table");
      if (Object.values(answer.used).includes("changed")) changed(id);
    } catch (e) {
      setFound(undefined);
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  now.current = { run: () => void run(), nodes };
  const rows = useMemo<Rows | undefined>(() => {
    if (!found) return;
    const names = [...new Set(found.rows.flatMap((r) => Object.keys(r)))];
    // A date comes as code.
    const plain = (v: unknown) => { const date = typeof v === "string" && /^new Date\("(.*)"\)$/.exec(v); return cellOf(date ? time(Date.parse(date[1])) : v); };
    return { columns: names.map((n) => ({ name: n, number: found.rows.every((r) => typeof r[n] !== "string"), editable: false })), rows: found.rows.map((r) => names.map((n) => plain(r[n]))), keys: [], more: false, affected: null, took: found.took, fixed: null };
  }, [found]);
  const pick = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...calls.map((name) => ({ label: name, hint: name === call ? "open" : undefined, run: () => onCall(name) })),
      "separator",
      { label: "New Call", run: onNew },
      { label: "Open as a File", hint: file, run: () => openFile(`${root}/${file}`) },
    ] });
  };
  const used = Object.entries(found?.used ?? {});
  return (
    <div className="kc" data-code>
      <div className="kc-half">
        <div className="db-bar">
          {busy
            ? <button onClick={() => void kvEnd(id).catch(fail)}>Stop</button>
            : <button className="main" disabled={!project.database} title={MAC ? "⌘↩" : "Ctrl+Enter"} onClick={() => void run()}>Run</button>}
          <button className="kd-history" onClick={pick}>{call} {chevron(true)}</button>
          <span className="db-gap" />
          <span className="hint kc-context" title={`${project.there ? `${project.app} opens the database of the app. ` : ""}When Brisa runs a call, it is the one that shows here.`}><code>kv</code> is {project.copy ? "the copy" : project.database || "not there yet"}</span>
        </div>
        <div ref={place} className="kc-editor" />
      </div>
      <div className="kc-half">
        <div className="db-bar" role="tablist">
          {(["table", "json", "log"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ table: "Table", json: "JSON", log: "Console" }[t]}{t === "log" && !!found?.log.length && ` (${found.log.length})`}</button>)}
          <span className="db-gap" />
          {found && <span className="hint db-cut">{used.length > 0 && `${used.map(([t, how]) => `${how} ${t}`).join(", ")}, `}{found.took} ms</span>}
        </div>
        {error && <div className="db-error">{error}</div>}
        {!found ? !error && <div className="db-note">What the last expression gives shows here.</div>
          : tab === "json" ? <pre className="kc-text">{found.json}</pre>
          : tab === "log" ? <pre className="kc-text">{found.log.join("\n") || "Nothing was logged. console.log shows here."}</pre>
          : found.empty ? <div className="db-note">{found.empty}</div>
          : <Grid id={id} name={name} rows={rows!} empty="undefined" toText={textOfRows(rows!)} />}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
/** So that it is not added again when the call opens anew. */
let lastAdded = 0;
