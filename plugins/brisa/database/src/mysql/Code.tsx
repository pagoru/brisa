/** The queries of the project, beside its tables: files of `db/queries` that run on the database that shows. */
import { Prec, StateField, EditorState } from "@codemirror/state";
import { Decoration, EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { baseActions } from "@brisa/parts/editor/keymap";
import { darcula } from "@brisa/parts/editor/theme";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { chevron } from "@brisa/parts/icons";
import { MAC } from "@brisa/parts/keys";
import { useProject } from "@brisa/parts/project";
import { setting } from "@brisa/parts/settings/store";
import { dbQueryRead } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";
import { Grid } from "../Grid";
import { createQuery, flush, saveLater } from "../queries";
import { ask, refreshQueries, useDatabases } from "../store";
import { changed, connectionOf, myEnd, myRun, whereIs, queriesIn, queryFile, type MyAnswer, type MyProject, type MyTableInfo } from "./api";
import { openValues, mysql, statements } from "./language";
import { useSure } from "./sure";
import { fail } from "./use";

/** Text to add to a query. With a place, at the line that is there. */
export type Added = { text: string; turn: number; x?: number; y?: number };
type Props = {
  id: string;
  name: string;
  project: MyProject;
  tables: MyTableInfo[];
  /** The query that is open. */
  query?: string;
  added?: Added;
  onQuery: (name: string) => void;
  onUsed: (used: MyAnswer["used"]) => void;
};

export function Code(p: Props) {
  const { root } = useProject();
  const { queries } = useDatabases(root);
  const folder = queriesIn(root), all = queries[folder];
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const query = all?.find((q) => q.name === p.query) ?? all?.[0];
  const create = () => void createQuery(folder, "", "Query", "").then((q) => p.onQuery(q.name), fail);
  // The first thing dropped here starts the first query.
  useEffect(() => { if (all && !all.length && p.added) create(); }, [all, p.added?.turn]);
  if (!all) return <div className="db-note">Reading…</div>;
  if (!query) return <div className="db-part" data-code><div className="db-note">Drag a table here to start a query, or <button className="krv-link kd-inline" onClick={create}>start with an empty one</button>.</div></div>;
  return <Query key={query.name} {...p} query={query.name} all={all.map((q) => q.name)} onNew={create} />;
}

const here = (state: EditorState) => {
  const { from, to } = state.selection.main;
  if (from !== to) return { from, to };
  const all = statements(state.doc.toString()), at = state.doc.lineAt(from);
  return all.find((s) => s.from <= from && from <= s.to) ?? all.find((s) => s.from >= at.from) ?? all.at(-1);
};
/** Marks the statement that would run, where there are others. */
const marked = StateField.define({
  create: (state) => marks(state),
  update: (old, tr) => (tr.docChanged || tr.selection ? marks(tr.state) : old),
  provide: (f) => EditorView.decorations.from(f),
});
function marks(state: EditorState) {
  const now = here(state);
  if (!now || state.selection.main.from !== state.selection.main.to || statements(state.doc.toString()).length < 2) return Decoration.none;
  const lines = [];
  for (let n = state.doc.lineAt(now.from).number; n <= state.doc.lineAt(now.to).number; n++) lines.push(Decoration.line({ class: "sl-now" }).range(state.doc.line(n).from));
  return Decoration.set(lines);
}

function Query({ id, name, project, tables, query, all, added, onQuery, onUsed, onNew }: Props & { query: string; all: string[]; onNew: () => void }) {
  const { openFile, root } = useProject();
  const sure = useSure();
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const now = useRef({ run: (_all: boolean) => {}, tables });
  const [ready, setReady] = useState(false);
  const [found, setFound] = useState<MyAnswer>();
  const [tab, setTab] = useState<"table" | "json" | "plan">("table");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  /** What the statement leaves open, such as `:user`. */
  const [open, setOpen] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [several, setSeveral] = useState(false);
  const q = { connection: queriesIn(root), schema: "", name: query };

  useEffect(() => {
    let editor: EditorView | undefined, gone = false;
    const look = (state: EditorState) => {
      const at = here(state), names = at ? openValues(state.sliceDoc(at.from, at.to)) : [];
      setOpen((old) => (old.join() === names.join() ? old : names));
      setSeveral(statements(state.doc.toString()).length > 1);
    };
    void (async () => {
      await flush(q);
      const text = await dbQueryRead(q.connection, "", query);
      if (gone) return;
      editor = view.current = new EditorView({
        parent: place.current!,
        state: EditorState.create({
          doc: text,
          extensions: [
            Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (now.current.run(false), true) }])),
            baseActions, basicSetup, mysql(() => now.current.tables), darcula("query.sql"), marked,
            EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) saveLater(q, u.state.doc.toString(), (e) => setError(`This query is not saved. ${said(failure(e))}`));
              if (u.docChanged || u.selectionSet) look(u.state);
            }),
          ],
        }),
      });
      look(editor.state);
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
    // Between two others, never inside of one.
    const inside = over === undefined ? undefined : statements(doc.toString()).find((s) => over <= s.to);
    const at = inside ? inside.from : doc.toString().trimEnd().length;
    const insert = inside ? `${added.text}\n\n` : `${at ? "\n\n" : ""}${added.text}\n`;
    editor.dispatch({ changes: { from: at, to: inside ? at : doc.length, insert }, selection: { anchor: at + insert.trimEnd().length }, scrollIntoView: true });
    editor.focus();
  }, [ready, added?.turn]);

  const run = async (whole: boolean) => {
    const state = view.current?.state, at = state && here(state);
    if (!at || busy) return;
    const text = whole ? state.doc.toString() : state.sliceDoc(at.from, at.to);
    setBusy(true);
    setError("");
    onUsed({});
    // On a copy there is nothing to lose.
    const free = !!project.copy || !project.options.askName && (project.options.confirm ? project.options.confirm === "off" : !setting("database.mysql.confirmWrites"));
    try {
      const go = (write: boolean) => ask(connectionOf(id), myRun(id, name, text, values, write, tables));
      const answer = await go(free).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        const { call, every } = e as { call: string; every: boolean };
        if (!await sure({ always: true, text: `${every ? `This ${call} has no WHERE, so it changes every row.` : `This changes the database, with ${call}.`} Run it on ${whereIs(project)}?`, ok: "Run" })) throw { kind: "cancelled" };
        return go(true);
      });
      setFound(answer);
      onUsed(answer.used);
      if (Object.values(answer.used).includes("changed") || !answer.rows) changed(id);
    } catch (e) {
      setFound(undefined);
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  now.current = { run: (all) => void run(all), tables };
  const pick = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...all.map((name) => ({ label: name, hint: name === query ? "open" : undefined, run: () => onQuery(name) })),
      "separator",
      { label: "New Query", run: onNew },
      { label: "Open as a File", hint: queryFile(project.paths, query), run: () => openFile(`${root}/${queryFile(project.paths, query)}`) },
    ] });
  };
  const used = Object.entries(found?.used ?? {});
  return (
    <div className="kc" data-code>
      <div className="kc-half">
        <div className="db-bar">
          {busy
            ? <button onClick={() => void myEnd(id).catch(fail)}>Stop</button>
            : <button className="main" title={`What is selected, or the statement at the cursor (${MAC ? "⌘↩" : "Ctrl+Enter"})`} onClick={() => void run(false)}>Run</button>}
          {several && <button disabled={busy} title="Every statement, in one transaction" onClick={() => void run(true)}>Run All</button>}
          <button className="kd-history" onClick={pick}>{query} {chevron(true)}</button>
          <span className="db-gap" />
          <span className="hint kc-context">on {whereIs(project)}</span>
        </div>
        {open.length > 0 && <div className="sl-values">{open.map((v) => <label key={v}>{v} <input aria-label={v} spellCheck={false} placeholder="NULL" value={values[v] ?? ""} onChange={(e) => setValues({ ...values, [v]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void run(false)} /></label>)}</div>}
        <div ref={place} className="kc-editor" />
      </div>
      <div className="kc-half">
        <div className="db-bar" role="tablist">
          {(["table", "json", "plan"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ table: "Table", json: "JSON", plan: "Plan" }[t]}{t === "plan" && found?.plan.some((p) => p.slow) && " !"}</button>)}
          <span className="db-gap" />
          {found && <span className="hint db-cut">{used.length > 0 && `${used.map(([t, how]) => `${how} ${t}`).join(", ")}, `}{found.took} ms</span>}
        </div>
        {error && <div className="db-error">{error}</div>}
        {!found ? !error && <div className="db-note">The answer of the query shows here.</div>
          : tab === "plan" ? <div className="sl-plan">{found.plan.length ? found.plan.map((p, i) => <div key={i} className={p.slow ? "slow" : undefined} style={{ marginLeft: p.depth * 18 }}>{p.about}<code>{p.text}</code></div>) : <span className="hint">MySQL has no plan for this statement.</span>}</div>
          : !found.rows ? <div className="db-note">{found.changed ? `${found.changed} ${found.changed === 1 ? "row" : "rows"} changed.${found.last ? ` The new one is ${found.last}.` : ""}` : "Done."}</div>
          : tab === "json" ? <pre className="kc-text">{found.json}</pre>
          : <Grid id={connectionOf(id)} name={name} rows={found.rows} />}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
/** So that it is not added again when the query opens anew. */
let lastAdded = 0;
