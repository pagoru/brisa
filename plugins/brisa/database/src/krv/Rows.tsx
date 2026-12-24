/** The rows of a Deno KRV table, and one of them as a form. */
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Rows } from "@brisa/parts/database/api";
import { counted, edited, type Edits } from "../edits";
import { failure, said } from "@brisa/parts/database/format";
import { Grid } from "../Grid";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { cellOf, changed, krvDelete, krvInsert, krvRestore, krvRows, krvSave, krvText, literalOf, STORED, whereOf, type KrvPage, type KrvRowData, type KrvRows, type KrvTableInfo } from "./api";
import { fail as tell } from "./use";
import { DeleteDialog, keys, NewRow, RowPanel } from "./RowPanel";
import "@brisa/parts/database/krv/krv.css";

type Props = {
  id: string;
  name: string;
  table: KrvTableInfo;
  where: string;
  onTable: (name: string, where: string) => void;
  onRow: (row?: KrvRowData) => void;
  /** The same as a call. */
  onCode: (text: string) => void;
};

export function RowsTab({ id, name, table, where: given, onTable, onRow, onCode }: Props) {
  const [page, setPage] = useState<KrvPage>({ table: table.name, where: given, filter: "", reverse: true, deleted: false, offset: 0 });
  const [where, setWhere] = useState(given);
  const [filter, setFilter] = useState("");
  const [found, setFound] = useState<{ page: KrvPage; value: KrvRows }>();
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<{ key: string } | "new">();
  const [deleting, setDeleting] = useState<number>();
  const turn = useRef(0);

  const read = async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const value = await ask(id, krvRows(id, page));
      if (mine === turn.current) setFound({ page, value }), setError("");
    } catch (e) {
      if (mine === turn.current) setError(said(failure(e)));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };
  useEffect(() => {
    void read();
    const hear = (e: Event) => (e as CustomEvent).detail === id && void read();
    addEventListener("brisa:krv", hear);
    return () => removeEventListener("brisa:krv", hear);
  }, [page]);

  const go = (part: Partial<KrvPage>) => setPage({ ...page, where, filter, offset: 0, ...part });
  const list = found?.value.rows ?? [];
  const locked = !!found?.value.fixed;
  const names = table.fields.filter((f) => f.name !== "expireAt" || list.some((r) => r.values.expireAt !== undefined));
  const rows = useMemo<Rows | undefined>(() => found && {
    columns: names.map((f) => ({ name: f.name, number: f.plain === "number" || f.plain === "bigint", editable: !f.key && !f.fixed && !f.ref && !/[*#]/.test(f.stored), hint: f.stored ? STORED[f.stored] : f.ref ? `→ ${f.ref}` : undefined })),
    rows: list.map((r) => names.map((f) => cellOf(r.values[f.name], f.plain))),
    keys: list.map((r) => JSON.stringify(r.key)),
    more: found.value.more, affected: null, took: found.value.took, fixed: found.value.fixed,
  }, [found, table]);

  const isGone = (i: number) => list[i]?.values.deletedAt !== undefined;
  const sideRow = side && side !== "new" ? list.find((r) => JSON.stringify(r.key) === side.key) : undefined;
  useEffect(() => onRow(sideRow), [sideRow && JSON.stringify(sideRow.key), sideRow?.version]);
  const dirty = Object.keys(edits).length > 0;
  const save = async () => {
    try {
      // In one commit for each row. Each checks that no one else changed it since it was read.
      const changes = Object.entries(edits).map(([key, cells]) => ({ key: JSON.parse(key), version: list.find((r) => JSON.stringify(r.key) === key)?.version ?? "", cells: Object.fromEntries(Object.entries(cells).map(([n, e]) => [n, e.value])) }));
      await ask(id, krvSave(id, table.name, changes));
      setEdits({});
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    }
  };
  const show = (name: string, where = "") => onTable(name, where);
  const restore = (i: number) => void krvRestore(id, list[i].key).then(() => changed(id), tell);
  const query = () => {
    const options = [where.trim() && `where: ${where.trim()}`, filter.trim() && `filter: ${filter.trim()}`, page.reverse && "reverse: true", page.deleted && "deleted: true", "limit: 100"].filter(Boolean);
    onCode(`await db.list(${literalOf(table.name)}, { ${options.join(", ")} });`);
  };

  const language = useMemo(() => [
    javascript({ typescript: false }),
    javascriptLanguage.data.of({
      autocomplete: (c: import("@codemirror/autocomplete").CompletionContext) => {
        const value = c.matchBefore(/(\w+):\s*"?[\w ]*$/);
        const field = value && table.fields.find((f) => f.name === /^\w+/.exec(value.text)![0]);
        if (field?.options) return { from: value!.from + /^\w+:\s*/.exec(value!.text)![0].length, options: field.options.map((o) => ({ label: field.plain === "option" ? JSON.stringify(o) : o, type: "constant" })) };
        const word = c.matchBefore(/\w*$/);
        if (!word || (!word.text && !c.explicit)) return null;
        return { from: word.from, options: table.fields.map((f) => ({ label: f.name, type: "property", detail: f.type.length > 24 ? undefined : f.type, apply: /[{,]\s*$/.test(c.state.sliceDoc(0, word.from)) ? `${f.name}: ` : f.name })) };
      },
    }),
  ], [table.name]);

  const single = !table.key.some((p) => p.startsWith("{"));
  const count = list.length;
  const from = found?.page.offset ?? 0;
  const bar = (
    <>
      {!single && (
        <>
          <button disabled={busy || from === 0} onClick={() => setPage({ ...page, offset: Math.max(0, from - 100) })}>Previous</button>
          <button disabled={busy || !found?.value.more} onClick={() => setPage({ ...page, offset: from + count })}>Next</button>
          <button disabled={locked} onClick={() => setSide("new")}>New Row</button>
          <span className="hint">{count > 0 && `${from + 1}–${from + count}, `}{found && `${found.value.took} ms`}{found?.value.how && `, ${found.value.how}`}</span>
        </>
      )}
      <span className="db-gap" />
      {dirty
        ? <><span className="hint">{counted(edits)}</span><button onClick={() => (setEdits({}), setError(""))}>Discard</button><button className="main" onClick={() => void save()}>Save Changes</button></>
        : locked && <span className="hint db-cut">{found!.value.fixed}</span>}
    </>
  );
  return (
    <>
      {!single && (
        <form className="db-bar" onSubmit={(e) => (e.preventDefault(), go({}))}>
          <code className="hint">where</code>
          <SqlField label="where" hint={'As { status: "paid" }'} file="where.js" value={where} language={language} onChange={setWhere} onEnter={() => go({})} />
          <code className="hint">filter</code>
          <SqlField label="filter" hint="As (row) => row.total > 50" file="where.js" value={filter} language={language} onChange={setFilter} onEnter={() => go({})} />
          <label className="db-live"><input type="checkbox" checked={page.reverse} onChange={(e) => go({ reverse: e.target.checked })} /> Newest first</label>
          <label className="db-live"><input type="checkbox" checked={page.deleted} onChange={(e) => go({ deleted: e.target.checked })} /> Deleted{table.deleted > 0 && ` (${table.deleted})`}</label>
          <button>{where === page.where && filter === page.filter ? "Reload" : "Apply"}</button>
          <button type="button" title="The same as a call, to go on from there" onClick={query}>To Code</button>
        </form>
      )}
      {error && <div className="db-error">{error}</div>}
      <div className="krv-split">
        {rows
          ? (
            <Grid
              id={id}
              name={name}
              rows={rows}
              page={found!.page}
              first={from}
              bar={bar}
              empty="undefined"
              toText={(rows, columns, format) => krvText(names.map((f) => f.name), rows.map((i) => names.map((f) => list[i].values[f.name])), columns, format)}
              mark={(i) => (isGone(i) ? "krv-gone" : "")}
              onCursor={(i) => i !== undefined && list[i] && side !== "new" && setSide({ key: rows.keys[i] })}
              more={(i, column) => {
                const field = names[column], value = list[i].values[field.name];
                return [
                  ...(field.ref && value !== undefined ? [{ label: `Open in ${field.ref}`, run: () => show(field.ref!, whereOf(keys[field.ref!], String(value))) }] : []),
                  ...(isGone(i) ? [{ label: "Restore Row", disabled: locked, run: () => restore(i) }] : [{ label: "Delete Row…", disabled: locked, run: () => setDeleting(i) }]),
                ];
              }}
              editing={locked ? undefined : { edits, hold: async (key) => { if (isGone(rows.keys.indexOf(key))) throw new Error("Restore this row first."); }, change: (row, column, old, edit) => setEdits((all) => edited(all, row, column, old, edit)), typing: () => {} }}
            />
          )
          : <div className="db-grid" />}
        {side === "new" && (
          <NewRow
            id={id}
            table={table}
            onClose={() => setSide(undefined)}
            onInsert={async (cells) => {
              const key = await ask(id, krvInsert(id, table.name, cells));
              changed(id);
              setSide({ key: JSON.stringify(key) });
            }}
          />
        )}
        {sideRow && (
          <RowPanel
            id={id}
            name={name}
            table={table}
            row={sideRow}
            edits={edits[JSON.stringify(sideRow.key)]}
            locked={locked}
            onChange={(f, text) => setEdits((all) => edited(all, JSON.stringify(sideRow.key), f.name, cellOf(sideRow.values[f.name], f.plain), { value: text }))}
            onTable={show}
            onDelete={() => setDeleting(list.indexOf(sideRow))}
            onRestore={() => restore(list.indexOf(sideRow))}
            onClose={() => setSide(undefined)}
          />
        )}
      </div>
      {deleting !== undefined && list[deleting] && (
        <DeleteDialog
          id={id}
          table={table}
          row={list[deleting]}
          onClose={() => setDeleting(undefined)}
          onDelete={async (options) => {
            const { key } = list[deleting];
            await ask(id, krvDelete(id, key, options));
            setEdits(({ [JSON.stringify(key)]: _, ...rest }) => rest);
            changed(id);
          }}
        />
      )}
    </>
  );
}
