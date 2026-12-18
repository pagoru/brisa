/** An editor for SQL, and the rows of the statement that ran last. */
import { closeCompletion } from "@codemirror/autocomplete";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { ask as confirm } from "@tauri-apps/plugin-dialog";
import { basicSetup } from "codemirror";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { actionKeymap } from "../editor/actions";
import { baseActions } from "../editor/keymap";
import { darcula } from "../editor/theme";
import { activeBindings } from "../keymap";
import { MAC } from "../keys";
import { useProject } from "../project";
import { setting } from "../settings/store";
import { dbCancel, dbForget, dbQuery, dbSchemas, type Connection, type Rows } from "./api";
import type { QueryParams } from "./cards";
import { Connect } from "./Connect";
import { failure, said } from "./format";
import { Grid } from "./Grid";
import { ask, useDatabases } from "./store";
import "./database.css";

export function QueryCard({ api, params }: IDockviewPanelProps<QueryParams>) {
  const { root } = useProject();
  const { connections, open, lost } = useDatabases(root);
  const connection = connections?.find((c) => c.id === params.connection);
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const run = useRef(() => {});

  // The text stays while the connection is closed: it is the user's work.
  useEffect(() => {
    const language = new Compartment();
    const runs = { key: "Mod-Enter", run: () => (run.current(), true) };
    let timer = 0;
    const editor = new EditorView({
      parent: place.current!,
      state: EditorState.create({
        doc: params.text ?? "",
        extensions: [
          Prec.highest(keymap.of([runs])),
          baseActions,
          actionKeymap(activeBindings(), MAC),
          basicSetup,
          darcula("query.sql"),
          language.of([]),
          EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            clearTimeout(timer);
            timer = window.setTimeout(() => api.updateParameters({ text: editor.state.doc.toString() }), 500);
          }),
        ],
      }),
    });
    view.current = editor;
    void LanguageDescription.matchLanguageName(languages, "MySQL")?.load()
      .then((support) => view.current === editor && editor.dispatch({ effects: language.reconfigure(support) }));
    return () => {
      clearTimeout(timer);
      view.current = undefined;
      editor.destroy();
    };
  }, []);

  return (
    <div className="database">
      <div ref={place} className="db-editor" />
      {!connections
        ? <div className="db-note">Reading the connections…</div>
        : !connection
        ? <div className="db-note">The connection of this query was removed.</div>
        : !open.has(connection.id)
        ? <Connect root={root} connection={connection} lost={lost[connection.id]} />
        : (
          <Results
            connection={connection}
            name={api.id}
            schema={params.schema}
            onSchema={(schema) => api.updateParameters({ schema })}
            view={() => view.current}
            run={run}
          />
        )}
    </div>
  );
}

type ResultsProps = {
  connection: Connection;
  name: string;
  schema: string;
  onSchema: (schema: string) => void;
  view: () => EditorView | undefined;
  run: { current: () => void };
};

function Results({ connection: { id, name: title }, name, schema, onSchema, view, run }: ResultsProps) {
  const [schemas, setSchemas] = useState<string[]>([]);
  const [rows, setRows] = useState<Rows>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ask(id, dbSchemas(id)).then(setSchemas, (e) => setError(said(failure(e))));
    return () => void dbForget(id, name).catch(() => {});
  }, []);

  const start = async () => {
    const editor = view();
    if (!editor || busy) return;
    closeCompletion(editor);
    const { from, to, head, empty } = editor.state.selection.main;
    const text = empty ? editor.state.doc.toString() : editor.state.sliceDoc(from, to);
    const ask1 = (write: boolean) => ask(id, dbQuery(id, name, schema, text, empty ? head : null, write));
    setBusy(true);
    setError("");
    try {
      const found = await ask1(false).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        const sure = await confirm(`This statement may change data or structure. Run it on ${title}?`, { title: "Database", kind: "warning", okLabel: "Run" });
        if (!sure) throw { kind: "cancelled" };
        return ask1(true);
      });
      setRows(found);
    } catch (e) {
      setRows(undefined);
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  run.current = () => void start();

  const summary = rows && (rows.affected !== null
    ? `${rows.affected} rows affected, ${rows.took} ms`
    : `${rows.more ? `The first ${rows.rows.length} rows` : `${rows.rows.length} rows`}, ${rows.took} ms`);
  return (
    <>
      <div className="db-bar">
        {busy
          ? <button onClick={() => void dbCancel(id, "query").catch((e) => setError(said(failure(e))))}>Cancel</button>
          : <button className="main" title={`The statement at the cursor, or the selected one (${MAC ? "⌘↩" : "Ctrl+Enter"})`} onClick={() => void start()}>Run</button>}
        <select aria-label="Database" value={schema} onChange={(e) => onSchema(e.target.value)}>
          <option value="" disabled={!!schema}>No database</option>
          {[...new Set(schema ? [...schemas, schema] : schemas)].map((s) => <option key={s}>{s}</option>)}
        </select>
        <span className="hint">{busy ? "Running…" : summary}</span>
        <span className="db-gap" />
        <span className="hint">{title}</span>
      </div>
      {error && <div className="db-error">{error}</div>}
      {rows && rows.affected === null ? <Grid id={id} name={name} rows={rows} /> : <div className="db-grid" />}
    </>
  );
}
