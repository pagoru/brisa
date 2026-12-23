/** A saved query of Deno KRV: TypeScript with `db`, and what its last expression gives. */
import { javascript } from "@codemirror/lang-javascript";
import { type CompletionContext } from "@codemirror/autocomplete";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useMemo, useRef, useState } from "react";
import { ask as confirm } from "../../dialog";
import { baseActions } from "../../editor/keymap";
import { darcula } from "../../editor/theme";
import { MAC } from "../../keys";
import { setting } from "../../settings/store";
import { dbQueryRead, type Connection, type Rows } from "../api";
import type { QueryParams } from "../cards";
import { failure, said } from "../format";
import { Grid } from "../Grid";
import { flush, saveLater } from "../queries";
import { ask } from "../store";
import { cellOf, changed, krvRun, krvTables, literalOf } from "./api";
import { useKrv } from "./KrvTree";

const METHODS = ["list", "find", "get", "insert", "update", "set", "delete", "restore", "compare", "purge"];

export function KrvQuery({ name, connection, params }: { name: string; connection: Connection; params: QueryParams }) {
  const { id } = connection;
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const { value: tables } = useKrv(id, () => krvTables(id));
  const now = useRef({ run: () => {}, tables, params });
  const [found, setFound] = useState<Awaited<ReturnType<typeof krvRun>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let editor: EditorView | undefined, gone = false;
    void (async () => {
      await flush(params);
      const text = await dbQueryRead(id, params.schema, params.name);
      if (gone) return;
      const complete = (c: CompletionContext) => {
        const method = c.matchBefore(/\bdb\.\w*$/);
        if (method) return { from: method.from + 3, options: METHODS.map((label) => ({ label, type: "method" })) };
        const table = c.matchBefore(/\bdb\.\w+\(\[?["\w.]*$/);
        if (table) return { from: table.from + table.text.indexOf("(") + 1, options: (now.current.tables ?? []).map((t) => ({ label: literalOf(t.name), type: "class", detail: `${t.count} rows` })) };
        const word = c.matchBefore(/\w+$/);
        if (!word) return null;
        const text = c.state.doc.toString();
        return { from: word.from, options: (now.current.tables ?? []).filter((t) => text.includes(literalOf(t.name).slice(1, -1))).flatMap((t) => t.fields.map((f) => ({ label: f.name, type: "property", detail: t.name }))) };
      };
      editor = view.current = new EditorView({
        parent: place.current!,
        state: EditorState.create({
          doc: text,
          extensions: [
            Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (now.current.run(), true) }])),
            baseActions, basicSetup, javascript({ typescript: true }), darcula("query.ts"),
            EditorState.languageData.of(() => [{ autocomplete: complete }]),
            EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
            EditorView.updateListener.of((u) => u.docChanged && saveLater(now.current.params, u.state.doc.toString(), (e) => setError(`This query is not saved. ${said(failure(e))}`))),
          ],
        }),
      });
    })().catch((e) => setError(said(failure(e))));
    return () => {
      gone = true;
      editor?.destroy();
    };
  }, []);

  const run = async () => {
    const text = view.current?.state.doc.toString();
    if (text === undefined || busy) return;
    setBusy(true);
    setError("");
    try {
      const go = (write: boolean) => ask(id, krvRun(id, name, text, write));
      setFound(await go(false).catch(async (e) => {
        if (failure(e).kind !== "writes") throw e;
        if (!await confirm(`This query changes rows, with db.${(e as { call: string }).call}. Run it on ${connection.name}?`, { title: "Database", kind: "warning", okLabel: "Run" })) throw { kind: "cancelled" };
        const done = await go(true);
        changed(id);
        return done;
      }));
    } catch (e) {
      setFound(undefined);
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  now.current = { run: () => void run(), tables, params };
  const rows = useMemo<Rows | undefined>(() => {
    if (!found) return;
    const names = [...new Set(found.rows.flatMap((r) => Object.keys(r)))];
    const plain = (n: string) => (/^(created|updated|expire|deleted)At$/.test(n) ? "time" as const : undefined);
    return { columns: names.map((n) => ({ name: n, number: found.rows.every((r) => typeof r[n] !== "string") && !plain(n), editable: false })), rows: found.rows.map((r) => names.map((n) => cellOf(r[n], r[n] === undefined ? undefined : plain(n)))), keys: [], more: false, affected: null, took: found.took, fixed: null };
  }, [found]);
  return (
    <div className="database">
      <div ref={place} className="db-editor" />
      <div className="db-bar">
        <button className="main" disabled={busy} title={MAC ? "⌘↩" : "Ctrl+Enter"} onClick={() => void run()}>Run</button>
        <span className="hint">{busy ? "Running…" : found && (found.empty || `${found.rows.length} ${found.rows.length === 1 ? "row" : "rows"}, ${found.took} ms`)}</span>
        <span className="db-gap" />
        <span className="hint">{connection.name}</span>
      </div>
      {error && <div className="db-error">{error}</div>}
      {rows ? <Grid id={id} name={name} rows={rows} empty="undefined" /> : <div className="db-grid"><div className="db-note">What the last expression gives shows here. <code>db</code> is the open database.</div></div>}
    </div>
  );
}
