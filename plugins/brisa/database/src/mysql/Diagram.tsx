/** The tables of a MySQL database as a diagram, with their rows or queries below it, and the migrations that its changes need. */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { chevron, redoIcon, undoIcon } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { changed, folderOf, myAdopt, myClear, myDefault, myPlace, myRefs, myUndo, time, type MyAnswer, type MyProject, type MyTableInfo } from "./api";
import { Canvas, type CanvasApi, type Selected } from "./Canvas";
import { Code, type Added } from "./Code";
import { Inspector } from "./Inspector";
import { RowsTab } from "./Rows";
import { arrange, diff, field, keyField, links, newTable, refName, spot, STARTERS, tableById, uid, usual, type Field, type Model, type Table } from "./model";
import { Review } from "./Review";
import { queriesOf } from "./snippets";
import { useSure } from "./sure";
import { fail, useMigrate } from "./use";

/** What the list, or another tab, asks to show. */
export type Wanted = { turn: number; table?: string; where?: string; query?: string; /** Its settings. */ options?: boolean; /** Asks to drop its tables. */ clear?: boolean };
type Props = {
  id: string;
  /** Only the rows or the queries, without the diagram. */
  data: boolean;
  /** Whether the rows or the code show below the tables. */
  bottom: boolean;
  onBottom: (open: boolean) => void;
  project: MyProject;
  tables?: MyTableInfo[];
  wanted?: Wanted;
  onDraft: (count: number) => void;
  /** To the list of the migrations. */
  onMigrations: () => void;
};

/** `orders`, or `orders_2` when there is one. */
const free = (m: Model, name: string) => { let n = name, i = 2; while (m.some((t) => t.name === n)) n = `${name}_${i++}`; return n; };
const freeField = (t: Table, name: string) => { let n = name, i = 2; while (t.fields.some((f) => f.name === n)) n = `${name}_${i++}`; return n; };

export function Diagram({ id, data, bottom, onBottom, project, tables, wanted, onDraft, onMigrations }: Props) {
  const name = `mysql:${id}`;
  const { openFile, root } = useProject();
  const sure = useSure();
  const migrate = useMigrate(id, project);
  const base = project.model;
  const collation = usual(project.collation, project.maria), fresh = (name: string, x: number, y: number) => newTable(name, x, y, [], collation);
  const [past, setPast] = useState<Model[]>([]);
  const [future, setFuture] = useState<Model[]>([]);
  const [model, setModel] = useState(base);
  const [selected, setSelected] = useState<Selected>();
  const [naming, setNaming] = useState<string>();
  /** The rows asked for, of a table or a view by its name. Until then, those of the first table. */
  const [asked, setRows] = useState<{ table: string; where: string }>();
  /** Selected to see its rows, not to change it. */
  const [quiet, setQuiet] = useState(false);
  /** What is below the tables. */
  const [kind, setKind] = useState<"rows" | "code">("rows");
  const below = bottom || data ? kind : undefined;
  const setBelow = (to: "rows" | "code") => { setKind(to); if (!below) onBottom(true); };
  const [query, setQuery] = useState<string>();
  const [added, setAdded] = useState<Added>();
  const [used, setUsed] = useState<MyAnswer["used"]>({});
  const [linked, setLinked] = useState<Record<string, number>>({});
  const [review, setReview] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [done, setDone] = useState<{ text: string; file: string; undo: boolean }>();
  const [running, setRunning] = useState(false);
  const [height, setHeight] = useState(40);
  const canvas = useRef<CanvasApi>(null);
  const card = useRef<HTMLDivElement>(null);
  const rows = asked && (!tables || tables.some((t) => t.name === asked.table) || model.some((t) => t.name === asked.table)) ? asked : base[0] && { table: base[0].name, where: "" };
  const pending = project.migrations.filter((m) => m.at === null);
  const locked = pending.length > 0 || project.options.readOnly;
  const steps = useMemo(() => diff(base, model), [base, model]);

  // Applied, undone or pulled: the files are the truth again.
  useEffect(() => {
    // The same table, which has its own id once it is applied.
    if (selected && !tableById(base, selected.table)) { const t = tableById(model, selected.table), to = t && base.find((b) => b.name === t.name); setSelected(to && { table: to.id }); }
    setModel(base);
    setPast([]);
    setFuture([]);
  }, [JSON.stringify(base.map((t) => ({ ...t, x: 0, y: 0 })))]);
  useEffect(() => { onDraft(steps.length); }, [steps.length]);
  useEffect(() => () => onDraft(0), []);
  useEffect(() => { if (wanted?.clear) void clear(); }, [wanted?.turn]);
  useEffect(() => {
    if (!wanted || !tables) return;
    if (wanted.table) showNamed(wanted.table, wanted.where ?? "");
    if (wanted.query !== undefined) setQuery(wanted.query), setBelow("code");
  }, [wanted?.turn, !tables]);

  const clear = async () => {
    const text = `Delete every table and function of ${project.database}, with its rows? ${project.loose ? "" : "The project's files stay, and its migrations can run again from the first one. "}${project.copy ? "It is a copy: the database it was made from is not touched." : "It is backed up first, so Backups can bring it back."}`;
    if (await sure({ always: true, text, ok: "Clear" })) await myClear(id).then(() => changed(id), fail);
  };
  const change = (next: Model) => {
    if (locked) return fail({ kind: "message", message: project.options.readOnly ? `${project.database} is read only. Its Settings change that.` : "Run what is pending first, so the tables and the rows match." });
    setPast([...past, model]);
    setFuture([]);
    setModel(next);
    setDone(undefined);
  };
  const back = () => { const last = past.at(-1); if (last) setFuture([model, ...future]), setPast(past.slice(0, -1)), setModel(last); };
  const again = () => { const [next, ...rest] = future; if (next) setPast([...past, model]), setFuture(rest), setModel(next); };
  /** Places are no change of the tables: they are saved right away. */
  const place = (m: Model) => void myPlace(id, Object.fromEntries(m.flatMap((t) => (tableById(base, t.id) ? [[tableById(base, t.id)!.name, [t.x, t.y]]] : [])))).catch(fail);
  const edit = (table: string, to: (t: Table) => Table) => change(model.map((t) => (t.id === table ? to(t) : t)));
  const create = (x: number, y: number) => {
    const at = spot(model, x, y);
    const t = fresh(free(model, "table"), at.x, at.y);
    change([...model, t]);
    setSelected({ table: t.id });
    setNaming(t.id);
  };
  const setField = (table: string, f: Field) => edit(table, (t) => ({ ...t, fields: t.fields.some((x) => x.id === f.id) ? t.fields.map((x) => (x.id === f.id ? f : x)) : [...t.fields, { ...f, name: freeField(t, f.name) }] }));
  const link = (from: Selected, to: string | { x: number; y: number }) => {
    const source = tableById(model, from.table)!;
    const target = typeof to === "string" ? tableById(model, to)! : fresh(free(model, "table"), Math.round(to.x / 10) * 10, Math.round((to.y - 16) / 10) * 10);
    if (!keyField(target)) return fail({ kind: "message", message: `${target.name} has a key of several columns, so one column cannot refer to it.` });
    const old = source.fields.find((f) => f.id === from.field && !f.key);
    if (from.field && source.id === target.id && !old) return;
    const made = old
      ? { ...old, kind: "ref" as const, ref: target.id, options: undefined, declared: undefined, size: undefined, touch: undefined, default: undefined, check: undefined, index: old.index || "index" as const, onDelete: old.optional ? "SET NULL" as const : "CASCADE" as const }
      : field({ name: freeField(source, refName(target)), kind: "ref", ref: target.id, index: "index", onDelete: "CASCADE" });
    const next = model.map((t) => (t.id === source.id ? { ...t, fields: old ? t.fields.map((f) => (f.id === old.id ? made : f)) : [...t.fields, made] } : t));
    change(typeof to === "string" ? next : [...next, target]);
    if (typeof to === "string") setSelected({ table: source.id, field: made.id });
    else setSelected({ table: target.id }), setNaming(target.id);
  };
  const remove = ({ table, field: f }: Selected) => {
    const t = tableById(model, table)!, gone = t.fields.find((x) => x.id === f);
    if (f) {
      if (!gone || (gone.key && t.fields.filter((x) => x.key).length === 1)) return;
      edit(table, (t) => ({ ...t, fields: t.fields.filter((x) => x.id !== f) }));
      return setSelected({ table });
    }
    // What referred to it keeps its values.
    const kept = keyField(t)?.kind ?? "integer";
    change(model.filter((t) => t.id !== table).map((t) => ({ ...t, fields: t.fields.map((x) => (x.ref === table ? { ...x, kind: kept, size: keyField(t)?.size, ref: undefined, onDelete: "" as const, index: "" as const } : x)) })));
    setSelected(undefined);
  };
  const many = (table: string, f: string) => {
    const from = tableById(model, table)!, to = tableById(model, from.fields.find((x) => x.id === f)!.ref)!;
    // Both are its key, so a pair is only there once.
    const ref = (t: Table, more = {}) => field({ name: refName(t), kind: "ref", ref: t.id, key: true, onDelete: "CASCADE", ...more });
    const between: Table = { ...fresh(free(model, `${from.name}_${to.name}`), 0, 0), fields: [ref(from), ref(to, { index: "index" })], ...spot(model, (from.x + to.x) / 2, (from.y + to.y) / 2) };
    change([...model.map((t) => (t.id === table ? { ...t, fields: t.fields.filter((x) => x.id !== f) } : t)), between]);
    setSelected({ table: between.id });
  };
  /** The same relation, kept by the other table. */
  const flip = (table: string, f: string) => {
    const from = tableById(model, table)!, to = tableById(model, from.fields.find((x) => x.id === f)!.ref)!;
    const made = field({ name: freeField(to, refName(from)), kind: "ref", ref: from.id, index: "index", onDelete: "CASCADE" });
    change(model.map((t) => (t.id === table ? { ...t, fields: t.fields.filter((x) => x.id !== f) } : t)).map((t) => (t.id === to.id ? { ...t, fields: [...t.fields, made] } : t)));
    setSelected({ table: to.id, field: made.id });
  };
  const show = (name: string, where = "") => {
    const table = base.find((t) => t.name === name)?.id;
    setSelected(table ? { table } : undefined);
    setQuiet(true);
    setRows({ table: name, where });
    setBelow("rows");
    setLinked({});
    if (table) requestAnimationFrame(() => fit(table));
  };
  // While it is hidden it has no size to fit in.
  const fitted = useRef(!data);
  const fit = (table?: string) => { if (data) fitted.current = false; else canvas.current?.fit(table); };
  useEffect(() => { if (!data && !fitted.current) fitted.current = true, requestAnimationFrame(() => canvas.current?.fit()); }, [data]);
  // The panel beside it may have come over the table.
  useEffect(() => { if (selected && !quiet && !data) requestAnimationFrame(() => canvas.current?.show(selected.table)); }, [selected?.table, quiet]);
  // Opened or closed: the tables have other room.
  const opened = useRef(bottom);
  useEffect(() => {
    if (opened.current === bottom) return;
    opened.current = bottom;
    if (!bottom) setLinked({}), setUsed({});
    requestAnimationFrame(() => fit());
  }, [bottom]);
  const showNamed = (name: string, where: string) => { if (tables?.some((t) => t.name === name)) show(name, where); };
  const showId = (table: string) => { const t = tableById(base, table); if (t) show(t.name); };
  /** Counts what belongs to a row, on the lines of its table. */
  const onRow = (key?: string, values?: Record<string, unknown>) => {
    const t = rows && base.find((t) => t.name === rows.table);
    if (!key || !t) return setLinked({});
    void myRefs(id, t.name, key).then((refs) => {
      const found: Record<string, number> = {};
      for (const r of refs) { const other = base.find((x) => x.name === r.table); if (other) found[other.id] = (found[other.id] ?? 0) + r.count; }
      for (const l of links(base)) if (l.from.id === t.id) found[l.to.id] ??= values?.[l.field.name] == null ? 0 : 1;
      setLinked(found);
    }, () => {});
  };
  /** Asks which query, and adds it to the one that is open. */
  const toCode = async (table: string, x: number, y: number) => {
    const info = tables?.find((t) => t.name === tableById(base, table)?.name);
    if (!info) return fail({ kind: "message", message: "This table is new. Apply the changes to query it." });
    const over = document.elementFromPoint(x, y)?.closest(".cm-content") ? { x, y } : {};
    setMenu({ x, y, items: (await queriesOf(id, info)).map(({ label, text }) => ({ label, run: () => (setBelow("code"), setAdded({ text, turn: Date.now(), ...over })) })) });
  };
  const tidy = () => { const next = arrange(model); setModel(next); place(next); requestAnimationFrame(() => canvas.current?.fit()); };
  const discard = async () => {
    if (steps.length > 2 && !await confirm(`Discard ${steps.length} changes of the tables?`, { title: "Tables", kind: "warning", okLabel: "Discard" })) return;
    change(base);
    setSelected(undefined);
  };
  const run = async () => {
    setRunning(true);
    await migrate();
    setRunning(false);
  };
  const history = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...[...project.migrations].reverse().map((m) => ({ label: m.name, hint: m.at ? time(m.at) : "pending", run: () => openFile(m.file) })),
      ...(project.migrations.length ? ["separator" as const] : []),
      ...(project.main || project.loose ? [] : [{ label: `Use This One in the App`, run: () => void myDefault(id).then(() => changed(id), fail) }]),
      { label: `Open ${project.paths.app.split("/").at(-1)}`, run: () => openFile(`${root}/${project.paths.app}`) },
      { label: "Open diagram.json", run: () => openFile(`${root}/${folderOf(project.paths.app)}diagram.json`) },
    ] });
  };
  const onKey = (e: React.KeyboardEvent) => {
    const typing = (e.target as Element).closest("input, textarea, select, .cm-editor, .db-cells");
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (typing || data) return;
    if (mod && key === "z") e.shiftKey ? again() : back();
    else if ((key === "delete" || key === "backspace") && selected) remove(selected);
    else if (key === "escape") setSelected(undefined);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const resize = (e: PointerEvent) => {
    e.preventDefault();
    const box = card.current!.getBoundingClientRect();
    const move = (to: globalThis.PointerEvent) => setHeight(Math.min(80, Math.max(20, ((box.bottom - to.clientY) / box.height) * 100)));
    addEventListener("pointermove", move);
    addEventListener("pointerup", () => removeEventListener("pointermove", move), { once: true });
  };

  const counts = Object.fromEntries((tables ?? []).map((t) => [t.name, t.count]));
  const info = rows && tables?.find((t) => t.name === rows.table);
  /** A table of the diagram, by the name that its rows have. */
  const rowsOf = (table: string) => tableById(base, table)?.name;
  return (
    <div className="database kd" ref={card} tabIndex={-1} onKeyDown={onKey}>
      {!data && <div className="db-bar kd-bar">
        <button disabled={locked} title="Or double click an empty place" onClick={() => { const at = canvas.current?.middle() ?? { x: 0, y: 0 }; create(Math.round(at.x / 10) * 10, Math.round(at.y / 10) * 10); }}>New Table</button>
        <button className="kd-small" title="Undo" aria-label="Undo" disabled={!past.length} onClick={back}>{undoIcon}</button>
        <button className="kd-small" title="Redo" aria-label="Redo" disabled={!future.length} onClick={again}>{redoIcon}</button>
        <button disabled={!model.length} onClick={tidy}>Arrange</button>
        {(!project.loose || !project.own) && <button className="kd-history" disabled={project.loose} onClick={history}>{project.migrations.length === 1 ? "1 migration" : `${project.migrations.length || "No"} migrations`} {chevron(true)}</button>}
        <span className="db-gap" />
        {steps.length > 0
          ? (
            <>
              <span className="hint">{steps.length} {steps.length === 1 ? "change" : "changes"} not applied</span>
              <button onClick={() => void discard()}>Discard</button>
              <button className="main" onClick={() => setReview(true)}>Apply…</button>
            </>
          )
          : null}
        {!below && <button data-code title="Queries on these tables. Drop a table here to query it" onClick={() => setBelow("code")}>Query</button>}
      </div>}
      {project.loose && (
        <div className="krv-pending">
          <span>{project.own ? `${project.database} is not made by this project's migrations, so changes of its tables go right to the server.` : `Changes of these tables go right to ${project.database}. With migrations, they reach other computers too.`}</span>
          {!project.own && <button className="db-button main" title="Writes its tables as the first migration of the project" onClick={() => void myAdopt(id).then(() => changed(id), fail)}>Use Migrations</button>}
        </div>
      )}
      {project.stopped && (
        <div className="krv-pending">
          <span>
            {project.stopped.name.replace(/^[\d-]+--\d+--/, "")} stopped at statement {project.stopped.at} of {project.stopped.of}: {project.stopped.error} What ran before stays.
            <pre className="sl-sql">{project.stopped.sql}</pre>
          </span>
          <button className="db-button" onClick={onMigrations}>See Them</button>
          <button className="db-button main" disabled={running || project.options.readOnly} onClick={() => void run()}>{running ? "Running…" : "Go On from There"}</button>
        </div>
      )}
      {pending.length > 0 && !project.stopped && (
        <div className="krv-pending">
          <span>The project's tables are newer than this database: {pending.length === 1 ? "one migration" : `${pending.length} migrations`} to run. {pending.map((m) => m.name.replace(/^[\d-]+--\d+--|\.sql$/g, "")).join(", ")}</span>
          <button className="db-button" onClick={onMigrations}>See Them</button>
          <button className="db-button" disabled={running || project.options.readOnly} onClick={() => void run()}>{running ? "Running…" : "Run"}</button>
        </div>
      )}
      <div className="kd-top" style={data ? { display: "none" } : undefined}>
        <div className="kd-view">
          <Canvas
            api={canvas}
            model={model}
            base={base}
            counts={counts}
            linked={linked}
            used={used}
            onCode={(t, x, y) => void toCode(t, x, y)}
            selected={selected}
            naming={naming}
            onSelect={(s, held) => { setSelected(s); setQuiet(!!held && (!selected || quiet)); if (s && below === "rows" && rows && rowsOf(s.table) && rowsOf(s.table) !== rows.table) setRows({ table: rowsOf(s.table)!, where: "" }), setLinked({}); }}
            onNaming={(t) => (t && locked ? undefined : setNaming(t))}
            onMove={(table, x, y, end) => { const next = model.map((t) => (t.id === table ? { ...t, x, y } : t)); setModel(next); if (end) place(next); }}
            onRename={(table, to) => edit(table, (t) => ({ ...t, name: free(model.filter((x) => x.id !== table), to) }))}
            onField={setField}
            onLink={link}
            onCreate={(x, y) => !locked && create(x, y)}
            onRows={showId}
          />
          {!model.length && (
            <div className="kd-empty">
              <b>No tables yet</b>
              <span className="hint">Brisa writes them as migrations, in {project.paths.migrations}.</span>
              <button className="main" onClick={() => create(0, 0)}>New Table</button>
              <span className="hint">Or start from</span>
              <div className="db-buttons">{Object.entries(STARTERS).map(([label, make]) => <button key={label} onClick={() => { change(make().map((t) => ({ ...t, collation }))); requestAnimationFrame(() => canvas.current?.fit()); }}>{label}</button>)}</div>
            </div>
          )}
          {model.length > 1 && !locked && !selected && <span className="hint kd-tip">Drag the dot of a table onto another to relate them, or a table onto Query to query it. Double click an empty place for a new one.</span>}
          <div className="kd-zoom">
            <button title="Smaller" aria-label="Smaller" onClick={() => canvas.current?.zoom(1 / 1.2)}>−</button>
            <button title="Bigger" aria-label="Bigger" onClick={() => canvas.current?.zoom(1.2)}>+</button>
            <button onClick={() => canvas.current?.fit()}>Show All</button>
          </div>
          {done && (
            <div className="kd-done" role="status">
              <span>{done.text}</span>
              {done.file && <button onClick={() => openFile(done.file)}>Open Migration</button>}
              {done.undo && project.undo && <button onClick={() => void myUndo(id).then(() => { changed(id); setDone({ text: "Undone. The files, the tables and the rows are as before.", file: "", undo: false }); }, fail)}>Undo</button>}
              <button aria-label="Close" onClick={() => setDone(undefined)}>×</button>
            </div>
          )}
        </div>
        {selected && !locked && !quiet && (
          <Inspector
            model={model}
            base={base}
            maria={project.maria}
            selected={selected}
            onField={setField}
            onRename={(table, to) => edit(table, (t) => ({ ...t, name: free(model.filter((x) => x.id !== table), to) }))}
            onSelect={setSelected}
            onDelete={remove}
            onCollation={(table, collation) => edit(table, (t) => ({ ...t, collation }))}
            onMany={many}
            onFlip={flip}
            onRows={showId}
            onDuplicate={(table) => { const t = tableById(model, table)!, copy = { ...t, more: t.more?.filter((l) => !l.startsWith("CONSTRAINT")), id: uid(), name: free(model, `${t.name}_copy`), x: t.x + 40, y: t.y + 40, fields: t.fields.map((f) => ({ ...f, id: uid(), indexName: undefined, linkName: undefined, checkName: undefined })) }; change([...model, copy]); setSelected({ table: copy.id }); setNaming(copy.id); }}
          />
        )}
      </div>
      {below && (
        <div className="kd-data" style={data ? { flex: 1, borderTop: 0 } : { height: `${height}%` }}>
          {!data && <div className="kd-edge" onPointerDown={resize} />}
          <div className="db-bar kd-below" role="tablist">
            <button role="tab" aria-selected={below === "rows"} onClick={() => setBelow("rows")}>{data ? "Rows" : rows ? `Rows of ${rows.table}` : "Rows"}</button>
            <button role="tab" data-code aria-selected={below === "code"} onClick={() => setBelow("code")}>Query</button>
            {data && below === "rows" && !!tables?.length && (
              <select aria-label="Table" value={rows?.table ?? ""} onChange={(e) => show(e.target.value)}>
                {tables.map((t) => <option key={t.name}>{t.name}</option>)}
              </select>
            )}
            {below === "rows" && rows?.where && <button onClick={() => show(rows.table)}>Show all rows</button>}
            <span className="db-gap" />
            {below === "rows" && steps.some((s) => s.rowsOf === info?.name) && <span className="hint">As they are, without the changes above</span>}
            {!data && <button onClick={() => onBottom(false)}>Close</button>}
          </div>
          <div className="db-part" hidden={below !== "rows"}>
            {info
              ? <RowsTab key={`${rows!.table} ${rows!.where}`} id={id} name={`${name}:${rows!.table}`} project={project} table={info} tables={tables!} where={rows!.where} onTable={showNamed} onRow={onRow} onCode={(text) => (setBelow("code"), setAdded({ text, turn: Date.now() }))} />
              : <div className="db-note">{!rows ? "The rows of the tables show here." : steps.length ? "This table is new. Apply the changes to add rows." : "Reading…"}</div>}
          </div>
          {below === "code" && <Code id={id} name={`${name}:query`} project={project} tables={tables ?? []} query={query} added={added} onQuery={setQuery} onUsed={setUsed} />}
        </div>
      )}
      {review && (
        <Review
          id={id}
          base={base}
          model={model}
          project={project}
          onClose={() => setReview(false)}
          onDone={(n, took, file, stopped) => {
            setReview(false);
            changed(id);
            setDone({ text: stopped || `${n} ${n === 1 ? "change" : "changes"} applied in ${took} ms.`, file, undo: true });
          }}
        />
      )}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
