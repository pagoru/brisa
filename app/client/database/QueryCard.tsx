/** A saved query in an editor, and the rows of the statement that ran last. */
import { closeCompletion } from "@codemirror/autocomplete";
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { ask as confirm } from "../dialog";
import { basicSetup } from "codemirror";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { actionKeymap } from "../editor/actions";
import { findInFile } from "../editor/find";
import { baseActions } from "../editor/keymap";
import { darcula } from "../editor/theme";
import { activeBindings } from "../keymap";
import { MAC } from "../keys";
import { useProject } from "../project";
import { setting } from "../settings/store";
import { dbCancel, dbForget, dbQuery, dbQueryRead, dbSchemas, type Connection, type Names, type Rows, type Schema } from "./api";
import { changeQuery, type QueryParams } from "./cards";
import { forgetNames, namesOf, queryLanguage } from "./completion";
import { Connect } from "./Connect";
import { failure, isShown, said } from "./format";
import { Grid } from "./Grid";
import { runOutline, toRun } from "./outline";
import { edits, flush, saveLater, startOf } from "./queries";
import { ask, useDatabases } from "./store";
import { KrvQuery } from "./krv/KrvQuery";
import "./database.css";

export function QueryCard(props: IDockviewPanelProps<QueryParams>) {
  const { root } = useProject();
  const { connections, open } = useDatabases(root);
  const connection = connections?.find((c) => c.id === props.params.connection);
  if (!connections) return <div className="database"><div className="db-note">Reading the connections…</div></div>;
  if (connection?.kind === "krv" && open.has(connection.id)) return <KrvQuery key={props.params.name} name={props.api.id} connection={connection} params={props.params} />;
  return <SqlQuery {...props} />;
}

function SqlQuery({ api, containerApi, params }: IDockviewPanelProps<QueryParams>) {
  const { root } = useProject();
  const { connections, open, lost } = useDatabases(root);
  const connection = connections?.find((c) => c.id === params.connection);
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const language = useRef(new Compartment()).current;
  const run = useRef(() => {});
  const [text, setText] = useState<string>();
  const [error, setError] = useState("");
  const now = useRef(params);
  now.current = params;

  useEffect(() => {
    let gone = false;
    // A rename of it, as from the tree, may be under way.
    void flush(params)
      .then(() => dbQueryRead(params.connection, params.schema, params.name))
      .then((found) => !gone && setText(found), (e) => !gone && setError(said(failure(e))));
    return () => void (gone = true);
  }, []);

  // The text can be changed while the connection is closed.
  useEffect(() => {
    if (text === undefined) return;
    const runs = { key: "Mod-Enter", run: () => (run.current(), true) };
    const editor = new EditorView({
      parent: place.current!,
      state: EditorState.create({
        doc: text,
        selection: { anchor: Math.min(startOf(now.current), text.length) },
        extensions: [
          Prec.highest(keymap.of([runs])),
          baseActions,
          actionKeymap(activeBindings(), MAC),
          basicSetup,
          findInFile,
          darcula("query.sql"),
          language.of(queryLanguage([], "", {})),
          runOutline,
          EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            setError("");
            saveLater(now.current, update.state.doc.toString(), (e) => setError(`This query is not saved. ${said(failure(e))}`));
          }),
        ],
      }),
    });
    view.current = editor;
    editor.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main.head, { y: "center" }) });
    const done = edits(() => now.current, {
      text: () => editor.state.doc.toString(),
      change: ({ end, from, text: more }) => {
        const { length } = editor.state.doc;
        const at = from + (end === null ? 0 : 1) + more.length - more.trimStart().length;
        const end1 = end === null ? [] : [{ from: end, insert: ";" }];
        editor.dispatch({ changes: [...end1, { from, to: length, insert: more }], selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
        editor.focus();
      },
    });
    return () => {
      done();
      view.current = undefined;
      editor.destroy();
      void flush(now.current);
    };
  }, [text]);

  return (
    <div className="database">
      {error && <div className="db-error">{error}</div>}
      <div ref={place} className="db-editor" />
      {!connections
        ? <div className="db-note">Reading the connections…</div>
        : !connection
        ? <div className="db-note">The connection of this query was removed.</div>
        : !open.has(connection.id)
        ? <Connect root={root} connection={connection} lost={lost[connection.id]} />
        : text !== undefined && (
          <Results
            connection={connection}
            name={api.id}
            schema={params.schema}
            onSchema={(schema) => void changeQuery(containerApi, params, schema, params.name).catch((e) => setError(said(failure(e))))}
            view={() => view.current}
            onLanguage={(next) => view.current?.dispatch({ effects: language.reconfigure(next) })}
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
  onLanguage: (language: Extension) => void;
  run: { current: () => void };
};

function Results({ connection, name, schema, onSchema, view, onLanguage, run }: ResultsProps) {
  const { id, name: title } = connection;
  const [schemas, setSchemas] = useState<Schema[]>([]);
  const [names, setNames] = useState<Record<string, Names>>({});
  /** Grows when tables may have changed. */
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState<Rows>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ask(id, dbSchemas(id)).then(setSchemas, (e) => setError(said(failure(e))));
    return () => void dbForget(id, name).catch(() => {});
  }, []);

  // Completion knows the chosen database, and any other once the text names it.
  const learn = (wanted: string) =>
    void namesOf(id, wanted).then((found) => setNames((all) => (all[wanted] === found ? all : { ...all, [wanted]: found })), () => {});
  useEffect(() => {
    if (schema) learn(schema);
  }, [schema, version]);
  useEffect(() => onLanguage(queryLanguage(schemas.map((s) => s.name), schema, names)), [schemas, schema, names]);
  const look = () => {
    const text = view()?.state.doc.toString().toLowerCase();
    for (const { name } of schemas) {
      const low = name.toLowerCase();
      if (text && !names[name] && (text.includes(`${low}.`) || text.includes(`\`${low}\`.`))) learn(name);
    }
  };
  useEffect(() => {
    look();
    const editor = view()?.dom;
    editor?.addEventListener("keyup", look);
    return () => editor?.removeEventListener("keyup", look);
  }, [schemas, names]);

  const start = async () => {
    const editor = view();
    if (!editor || busy) return;
    closeCompletion(editor);
    const { text, cursor } = toRun(editor.state);
    const ask1 = (write: boolean) => ask(id, dbQuery(id, name, schema, text, cursor, write));
    setBusy(true);
    setError("");
    try {
      const found = await ask1(false).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        const sure = await confirm(`This statement may change data or structure. Run it on ${title}?`, { title: "Database", kind: "warning", okLabel: "Run" });
        if (!sure) throw { kind: "cancelled" };
        const done = await ask1(true);
        forgetNames(id);
        setVersion((n) => n + 1);
        return done;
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
          : <button className="main" title={`What is outlined: the statement at the cursor, or the selected text (${MAC ? "⌘↩" : "Ctrl+Enter"})`} onClick={() => void start()}>Run</button>}
        <select aria-label="Database" value={schema} onChange={(e) => onSchema(e.target.value)}>
          <option value="" disabled={!!schema}>No database</option>
          {[...new Set([...schemas.filter((s) => isShown(connection, s)).map((s) => s.name), ...(schema ? [schema] : [])])].map((s) => <option key={s}>{s}</option>)}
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
