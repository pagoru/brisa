/** The calls of the project, beside its tables: files of the folder `calls` where `db` is the database that shows. */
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
import { callFile, callsIn, cellOf, changed, importIn, krvEnd, krvRun, krvText, literalOf, type KrvAnswer, type KrvProject, type KrvTableInfo } from "./api";
import { fail } from "./use";

const METHODS = ["list", "find", "get", "insert", "update", "set", "delete", "restore", "compare", "purge"];
/** Text to add to a call. With a place, at the line that is there. */
export type Added = { text: string; turn: number; x?: number; y?: number };

type Props = {
  id: string;
  name: string;
  project: KrvProject;
  tables: KrvTableInfo[];
  /** The call that is open. */
  call?: string;
  added?: Added;
  onCall: (name: string) => void;
  onUsed: (used: KrvAnswer["used"]) => void;
};

export function Code(p: Props) {
  const { root } = useProject();
  const { queries } = useDatabases(root);
  const folder = callsIn(root), calls = queries[folder];
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const call = calls?.find((q) => q.name === p.call) ?? calls?.[0];
  const create = () => void createQuery(folder, "", "Call", importIn(root)).then((q) => p.onCall(q.name), fail);
  // The first thing dropped here starts the first call.
  useEffect(() => { if (calls && !calls.length && p.added) create(); }, [calls, p.added?.turn]);
  if (!calls) return <div className="db-note">Reading…</div>;
  if (!call) return <div className="db-part" data-code><div className="db-note">Drag a table here to start a call, or <button className="krv-link kd-inline" onClick={create}>start with an empty one</button>.</div></div>;
  return <Call key={call.name} {...p} call={call.name} calls={calls.map((q) => q.name)} onNew={create} />;
}

function Call({ id, name, project, tables, call, calls, added, onCall, onUsed, onNew }: Props & { call: string; calls: string[]; onNew: () => void }) {
  const { openFile, root } = useProject();
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const now = useRef({ run: () => {}, tables });
  const [ready, setReady] = useState(false);
  const [found, setFound] = useState<KrvAnswer>();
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
        const method = c.matchBefore(/\bdb\.\w*$/);
        if (method) return { from: method.from + 3, options: METHODS.map((label) => ({ label, type: "method" })) };
        const table = c.matchBefore(/\bdb\.\w+\(\[?["\w.]*$/);
        if (table) return { from: table.from + table.text.indexOf("(") + 1, options: now.current.tables.map((t) => ({ label: literalOf(t.name), type: "class", detail: `${t.count} rows` })) };
        const word = c.matchBefore(/\w+$/);
        if (!word) return null;
        const text = c.state.doc.toString();
        return { from: word.from, options: now.current.tables.filter((t) => text.includes(literalOf(t.name).slice(1, -1))).flatMap((t) => t.fields.map((f) => ({ label: f.name, type: "property", detail: t.name }))) };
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
    const over = added.x === undefined ? undefined : editor.posAtCoords({ x: added.x, y: added.y! }, false);
    const line = over !== undefined && over < doc.length ? doc.lineAt(over) : undefined;
    // Between two others, or after the last one, whose answer it then is.
    const at = line ? line.from : doc.toString().trimEnd().length;
    const insert = line ? `${added.text}\n` : `${at ? "\n\n" : ""}${added.text}\n`;
    editor.dispatch({ changes: { from: at, to: line ? at : doc.length, insert }, selection: { anchor: at + insert.trimEnd().length }, scrollIntoView: true });
    editor.focus();
  }, [ready, added?.turn]);

  const run = async () => {
    const text = view.current?.state.doc.toString();
    if (text === undefined || busy) return;
    setBusy(true);
    setError("");
    onUsed({});
    // On a copy there is nothing to lose.
    const free = !!project.copy || (!project.remote && (project.options.confirm ? project.options.confirm === "off" : !setting("database.krv.confirmWrites")));
    try {
      const go = (write: boolean) => ask(id, krvRun(id, call, text, write));
      const answer = await go(free).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        if (!await confirm(`This call changes rows, with db.${(e as { call: string }).call}. Run it on ${project.database}?`, { title: "Database", kind: "warning", okLabel: "Run" })) throw { kind: "cancelled" };
        return go(true);
      });
      setFound(answer);
      setTab(answer.rows.length ? "table" : answer.log.length ? "log" : "table");
      onUsed(answer.used);
      if (Object.values(answer.used).includes("changed")) changed(id);
    } catch (e) {
      setFound(undefined);
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  now.current = { run: () => void run(), tables };
  const rows = useMemo<Rows | undefined>(() => {
    if (!found) return;
    const names = [...new Set(found.rows.flatMap((r) => Object.keys(r)))];
    const plain = (n: string) => (/^(created|updated|expire|deleted)At$/.test(n) ? "time" as const : undefined);
    return { columns: names.map((n) => ({ name: n, number: found.rows.every((r) => typeof r[n] !== "string") && !plain(n), editable: false })), rows: found.rows.map((r) => names.map((n) => cellOf(r[n], r[n] === undefined ? undefined : plain(n)))), keys: [], more: false, affected: null, took: found.took, fixed: null };
  }, [found]);
  const pick = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...calls.map((name) => ({ label: name, hint: name === call ? "open" : undefined, run: () => onCall(name) })),
      "separator",
      { label: "New Call", run: onNew },
      { label: "Open as a File", hint: callFile(project.paths, call), run: () => openFile(`${root}/${callFile(project.paths, call)}`) },
    ] });
  };
  const used = Object.entries(found?.used ?? {});
  return (
    <div className="kc" data-code>
      <div className="kc-half">
        <div className="db-bar">
          {busy
            ? <button onClick={() => void krvEnd(id).catch(fail)}>Stop</button>
            : <button className="main" disabled={!project.database} title={MAC ? "⌘↩" : "Ctrl+Enter"} onClick={() => void run()}>Run</button>}
          <button className="kd-history" onClick={pick}>{call} {chevron(true)}</button>
          <span className="db-gap" />
          <span className="hint kc-context" title={`${project.paths.app} opens the database of the app. When Brisa runs a call, it is the one that shows here.`}><code>db</code> is {project.copy ? "the copy" : project.database || "not there yet"}</span>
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
          : <Grid id={id} name={name} rows={rows!} empty="undefined" toText={(all, columns, format) => krvText(rows!.columns.map((c) => c.name), all.map((i) => rows!.columns.map((c) => found.rows[i][c.name])), columns, format)} />}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
/** So that it is not added again when the call opens anew. */
let lastAdded = 0;
