/** The project's Deno KRV tables as a diagram, their rows below it, and the migrations that its changes need. It is the `krv` folder of the project. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ask as confirm } from "../../dialog";
import { ContextMenu, type MenuAt } from "../../git/popups";
import { chevron, icons, redoIcon, undoIcon } from "../../icons";
import { useProject } from "../../project";
import type { Connection } from "../api";
import { failure, said } from "../format";
import { changed, krvAdopt, krvChoose, krvDefault, krvMigrate, krvPlace, krvProject, krvRefs, krvTables, krvUndo, time, whereOf, type KrvProject, type KrvRowData } from "./api";
import { Canvas, type CanvasApi, type Selected } from "./Canvas";
import { Databases, openFileOf } from "./Databases";
import { Inspector } from "./Inspector";
import { RowsTab } from "./KrvTable";
import { fail, useKrv } from "./KrvTree";
import { arrange, diff, field, keyField, links, newTable, singular, spot, STARTERS, tableById, uid, type Field, type Model, type Table } from "./model";
import { Review } from "./Review";
import { keys } from "./RowPanel";
import "./krv.css";
import "./diagram.css";

export type DiagramParams = { id: string };

export function DiagramCard({ params, containerApi, api }: IDockviewPanelProps<DiagramParams>) {
  const [id, setId] = useState(params.id);
  return <Loaded key={id} id={id} name={api.id} dock={containerApi} onChoose={setId} />;
}

function Loaded({ id, name, dock, onChoose }: { id: string; name: string; dock: IDockviewPanelProps["containerApi"]; onChoose: (id: string) => void }) {
  const { value, error } = useKrv(id, () => krvProject(id));
  if (error) return <div className="database"><div className="db-error">{error}</div></div>;
  if (!value) return <div className="database"><div className="db-note">Opening the database…</div></div>;
  return <Diagram id={id} name={name} project={value} dock={dock} onChoose={onChoose} />;
}

/** `orders.items`, or `orders_2` when there is one. */
const free = (m: Model, name: string) => { let n = name, i = 2; while (m.some((t) => t.name === n)) n = `${name}_${i++}`; return n; };
const freeField = (t: Table, name: string) => { let n = name, i = 2; while (t.fields.some((f) => f.name === n)) n = `${name}${i++}`; return n; };

function Diagram({ id, name, project, dock, onChoose }: { id: string; name: string; project: KrvProject; dock: IDockviewPanelProps["containerApi"]; onChoose: (id: string) => void }) {
  const { openFile, root } = useProject();
  const base = project.model;
  const [past, setPast] = useState<Model[]>([]);
  const [future, setFuture] = useState<Model[]>([]);
  const [model, setModel] = useState(base);
  const [selected, setSelected] = useState<Selected>();
  const [naming, setNaming] = useState<string>();
  const [rows, setRows] = useState<{ table: string; where: string }>();
  const [linked, setLinked] = useState<Record<string, number>>({});
  const [review, setReview] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [done, setDone] = useState<{ text: string; file: string; undo: boolean }>();
  const [running, setRunning] = useState(false);
  const [choosing, setChoosing] = useState<DOMRect>();
  const choose = (to: string) => {
    if (steps.length) return fail({ kind: "message", message: "Apply or discard the changes of the tables first." });
    onChoose(to);
  };
  const [height, setHeight] = useState(46);
  const canvas = useRef<CanvasApi>(null);
  const card = useRef<HTMLDivElement>(null);
  const { value: tables } = useKrv(id, () => krvTables(id));
  for (const t of tables ?? []) keys[t.name] = t.fields.find((f) => f.key)?.name ?? "id";
  const pending = project.migrations.filter((m) => !m.at);
  /** The project is here, but no database of it yet. */
  const none = !project.database;
  const locked = pending.length > 0 || none || project.loose;
  const steps = useMemo(() => diff(base, model), [base, model]);

  // Applied, undone or pulled: the files are the truth again.
  useEffect(() => { setModel(base); setPast([]); setFuture([]); }, [JSON.stringify(base.map((t) => ({ ...t, x: 0, y: 0 })))]);
  useEffect(() => { if (!steps.length) return; setDone(undefined); }, [steps.length]);

  const change = (next: Model) => {
    if (locked) return fail({ kind: "message", message: none ? "Choose a database first." : project.loose ? `${project.database} is not of this project, so its tables stay as they are.` : "Run the pending migration first, so the tables and the rows match." });
    setPast([...past, model]);
    setFuture([]);
    setModel(next);
  };
  const back = () => { const last = past.at(-1); if (last) setFuture([model, ...future]), setPast(past.slice(0, -1)), setModel(last); };
  const again = () => { const [next, ...rest] = future; if (next) setPast([...past, model]), setFuture(rest), setModel(next); };
  /** Places are no change of the tables: they are saved right away. */
  const place = (m: Model) => void krvPlace(id, Object.fromEntries(m.flatMap((t) => (tableById(base, t.id) ? [[tableById(base, t.id)!.name, [t.x, t.y]]] : [])))).catch(fail);
  const edit = (table: string, to: (t: Table) => Table) => change(model.map((t) => (t.id === table ? to(t) : t)));
  const create = (x: number, y: number) => {
    const at = spot(model, x, y);
    const t = newTable(free(model, "table"), at.x, at.y);
    change([...model, t]);
    setSelected({ table: t.id });
    setNaming(t.id);
  };
  const setField = (table: string, f: Field) => edit(table, (t) => ({ ...t, fields: t.fields.some((x) => x.id === f.id) ? t.fields.map((x) => (x.id === f.id ? f : x)) : [...t.fields, { ...f, name: freeField(t, f.name) }] }));
  const link = (from: Selected, to: string | { x: number; y: number }) => {
    const source = tableById(model, from.table)!;
    const target = typeof to === "string" ? tableById(model, to)! : newTable(free(model, "table"), Math.round(to.x / 10) * 10, Math.round((to.y - 16) / 10) * 10);
    if (!keyField(target)) return fail({ kind: "message", message: `${target.name} holds one value, so there is no row to refer to.` });
    const old = source.fields.find((f) => f.id === from.field && !f.key);
    if (from.field && source.id === target.id && !old) return;
    const made = old
      ? { ...old, kind: "ref" as const, ref: target.id, options: undefined, text: undefined, shape: "" as const, stored: "" }
      : field({ name: freeField(source, `${singular(target.name)}Id`), kind: "ref", ref: target.id });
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
    // What referred to it keeps its text.
    change(model.filter((t) => t.id !== table).map((t) => ({ ...t, fields: t.fields.map((x) => (x.ref === table ? { ...x, kind: "string" as const, ref: undefined, index: "" as const } : x)) })));
    setSelected(undefined);
  };
  const many = (table: string, f: string) => {
    const from = tableById(model, table)!, to = tableById(model, from.fields.find((x) => x.id === f)!.ref)!;
    const ref = (t: Table) => field({ name: `${singular(t.name)}Id`, kind: "ref", ref: t.id });
    const between: Table = { ...newTable(free(model, `${from.name.replace(/\./g, "_")}_${to.name.replace(/\./g, "_")}`), 0, 0, [ref(from), ref(to)]), ...spot(model, (from.x + to.x) / 2, (from.y + to.y) / 2) };
    change([...model.map((t) => (t.id === table ? { ...t, fields: t.fields.filter((x) => x.id !== f) } : t)), between]);
    setSelected({ table: between.id });
  };
  /** The same relation, kept by the other table. */
  const flip = (table: string, f: string) => {
    const from = tableById(model, table)!, to = tableById(model, from.fields.find((x) => x.id === f)!.ref)!;
    const made = field({ name: freeField(to, `${singular(from.name)}Id`), kind: "ref", ref: from.id });
    change(model.map((t) => (t.id === table ? { ...t, fields: t.fields.filter((x) => x.id !== f) } : t)).map((t) => (t.id === to.id ? { ...t, fields: [...t.fields, made] } : t)));
    setSelected({ table: to.id, field: made.id });
  };
  const show = (table: string, where = "") => {
    setSelected({ table });
    setRows({ table, where });
    setLinked({});
    requestAnimationFrame(() => canvas.current?.fit(table));
  };
  // The panel beside it may have come over the table.
  useEffect(() => { if (selected && !rows) requestAnimationFrame(() => canvas.current?.show(selected.table)); }, [selected?.table]);
  const showNamed = (name: string, where: string) => { const t = base.find((t) => t.name === name); if (t) show(t.id, where); };
  /** Counts what belongs to a row, on the lines of its table. */
  const onRow = (row?: KrvRowData) => {
    const t = rows && tableById(base, rows.table);
    if (!row || !t) return setLinked({});
    void krvRefs(id, t.name, row.key).then((refs) => {
      const found: Record<string, number> = {};
      for (const r of refs) { const other = base.find((x) => x.name === r.table); if (other) found[other.id] = (found[other.id] ?? 0) + r.count; }
      for (const l of links(base)) if (l.from.id === t.id) found[l.to.id] ??= row.values[l.field.name] === undefined ? 0 : 1;
      setLinked(found);
    }, () => {});
  };
  const tidy = () => { const next = arrange(model); setModel(next); place(next); requestAnimationFrame(() => canvas.current?.fit()); };
  const discard = async () => {
    if (steps.length > 2 && !await confirm(`Discard ${steps.length} changes of the tables?`, { title: "Tables", kind: "warning", okLabel: "Discard" })) return;
    change(base);
    setSelected(undefined);
  };
  const run = async () => {
    if (project.remote && !await confirm(`${project.database} is not copied first, so a migration that fails halfway stays that way. Run ${pending.length === 1 ? pending[0].name : `${pending.length} migrations`}?`, { title: "Tables", kind: "warning", okLabel: "Run" })) return;
    setRunning(true);
    await krvMigrate(id).catch(fail);
    setRunning(false);
    changed(id);
  };
  const history = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...[...project.migrations].reverse().map((m) => ({ label: m.name, hint: m.at ? time(m.at) : "pending", run: () => openFile(`${root}/${m.file}`) })),
      ...(project.migrations.length ? ["separator" as const] : []),
      ...(project.main || project.remote || none || project.loose ? [] : [{ label: `Use ${project.database} in the App Too`, run: () => void krvDefault(id).then(() => changed(id), fail) }]),
      { label: "Open tables.ts", run: () => openFile(`${root}/krv/tables.ts`) },
      { label: "Open diagram.json", run: () => openFile(`${root}/krv/diagram.json`) },
    ] });
  };
  const onKey = (e: React.KeyboardEvent) => {
    const typing = (e.target as Element).closest("input, textarea, select, .cm-editor, .db-cells");
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (typing) return;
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
  const info = rows && tables?.find((t) => t.name === tableById(base, rows.table)?.name);
  // The service's own idea of a connection: the diagram needs none to be set up.
  const connection = useMemo(() => ({ id, name: project.database, kind: "krv", krv: { file: "krv/tables.ts", name: "config", where: "file", path: project.database, url: "", secrets: "file", migrations: "krv/migrations" } }) as unknown as Connection, [id]);
  return (
    <div className="database kd" ref={card} tabIndex={-1} onKeyDown={onKey}>
      <div className="db-bar">
        <button disabled={locked} title="Or double click an empty place" onClick={() => { const at = canvas.current?.middle() ?? { x: 0, y: 0 }; create(Math.round(at.x / 10) * 10, Math.round(at.y / 10) * 10); }}>New Table</button>
        <button className="kd-small" title="Undo" aria-label="Undo" disabled={!past.length} onClick={back}>{undoIcon}</button>
        <button className="kd-small" title="Redo" aria-label="Redo" disabled={!future.length} onClick={again}>{redoIcon}</button>
        <button disabled={!model.length} onClick={tidy}>Arrange</button>
        <button className="kd-history" onClick={history}>{project.migrations.length === 1 ? "1 migration" : `${project.migrations.length || "No"} migrations`} {chevron(true)}</button>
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
        {steps.length === 0 && project.host && <span className="hint">{project.host}</span>}
        <button className="kd-db" title="Choose the database" onClick={(e) => setChoosing(e.currentTarget.getBoundingClientRect())}>{icons.database} {project.database || "Choose a database"} {chevron(true)}</button>
      </div>
      {none && (
        <div className="krv-pending">
          <span>These are the project's tables. There is no database for them on this computer yet.</span>
          <div className="kd-buttons">
            <button className="db-button" onClick={() => void openFileOf(id, onChoose)}>Open File…</button>
            <button className="db-button main" onClick={() => void krvChoose(id, { create: "krv/local.db" }).then((c) => onChoose(c.id), fail)}>Create krv/local.db</button>
          </div>
        </div>
      )}
      {project.loose && (
        <div className="krv-pending">
          <span>{project.own ? `${project.database} has other tables than this project. They were worked out from its rows.` : `These tables were worked out from the rows of ${project.database}.`}</span>
          {!project.own && <button className="db-button main" onClick={() => void krvAdopt(id).then(() => changed(id), fail)}>Use in This Project</button>}
        </div>
      )}
      {pending.length > 0 && !none && (
        <div className="krv-pending">
          <span>The project's tables are newer than this database: {pending.length === 1 ? "one migration" : `${pending.length} migrations`} to run. {pending.map((m) => m.name.replace(/^[\d-]+--\d+--/, "")).join(", ")}</span>
          <button className="db-button" disabled={running} onClick={() => void run()}>{running ? "Running…" : "Run"}</button>
        </div>
      )}
      <div className="kd-top">
        <div className="kd-view">
          <Canvas
            api={canvas}
            model={model}
            base={base}
            counts={none ? undefined : counts}
            linked={linked}
            validators={project.validators}
            selected={selected}
            naming={naming}
            onSelect={(s) => { setSelected(s); if (s && rows && tableById(base, s.table) && s.table !== rows.table) setRows({ table: s.table, where: "" }), setLinked({}); }}
            onNaming={(t) => (t && locked ? undefined : setNaming(t))}
            onMove={(table, x, y, end) => { const next = model.map((t) => (t.id === table ? { ...t, x, y } : t)); setModel(next); if (end) place(next); }}
            onRename={(table, to) => edit(table, (t) => ({ ...t, name: free(model.filter((x) => x.id !== table), to) }))}
            onField={setField}
            onLink={link}
            onCreate={(x, y) => !locked && create(x, y)}
            onRows={(t) => show(t)}
          />
          {!model.length && (
            <div className="kd-empty">
              <b>No tables yet</b>
              <span className="hint">They are kept in the project, in the folder krv.</span>
              <button className="main" onClick={() => create(0, 0)}>New Table</button>
              <span className="hint">Or start from</span>
              <div className="db-buttons"><button onClick={() => void openFileOf(id, onChoose)}>A Database File…</button>{Object.entries(STARTERS).map(([label, make]) => <button key={label} onClick={() => { change(make()); requestAnimationFrame(() => canvas.current?.fit()); }}>{label}</button>)}</div>
            </div>
          )}
          {model.length > 1 && !locked && !rows && <span className="hint kd-tip">Drag the dot of a table onto another to relate them. Double click an empty place for a new table.</span>}
          <div className="kd-zoom">
            <button title="Smaller" aria-label="Smaller" onClick={() => canvas.current?.zoom(1 / 1.2)}>−</button>
            <button title="Bigger" aria-label="Bigger" onClick={() => canvas.current?.zoom(1.2)}>+</button>
            <button onClick={() => canvas.current?.fit()}>Show All</button>
          </div>
          {done && (
            <div className="kd-done" role="status">
              <span>{done.text}</span>
              {done.file && <button onClick={() => openFile(`${root}/krv/migrations/${done.file}`)}>Open Migration</button>}
              {done.undo && project.undo && <button onClick={() => void krvUndo(id).then(() => { changed(id); setDone({ text: "Undone. The files and the rows are as before.", file: "", undo: false }); }, fail)}>Undo</button>}
              <button aria-label="Close" onClick={() => setDone(undefined)}>×</button>
            </div>
          )}
        </div>
        {selected && !locked && (selected.field || !rows) && (
          <Inspector
            model={model}
            base={base}
            selected={selected}
            validators={project.validators}
            onField={setField}
            onRename={(table, to) => edit(table, (t) => ({ ...t, name: free(model.filter((x) => x.id !== table), to) }))}
            onSelect={setSelected}
            onDelete={remove}
            onKey={(table, on) => edit(table, (t) => ({ ...t, fields: on ? [field({ name: "id", key: true }), ...t.fields] : t.fields.filter((f) => !f.key) }))}
            onMany={many}
            onFlip={flip}
            onRows={(t) => show(t)}
            onDuplicate={(table) => { const t = tableById(model, table)!, copy = { ...t, id: uid(), name: free(model, `${t.name}_copy`), x: t.x + 40, y: t.y + 40, fields: t.fields.map((f) => ({ ...f, id: uid(), placeholder: undefined })) }; change([...model, copy]); setSelected({ table: copy.id }); setNaming(copy.id); }}
          />
        )}
      </div>
      {rows && (
        <div className="kd-data" style={{ height: `${height}%` }}>
          <div className="kd-edge" onPointerDown={resize} />
          <div className="db-bar">
            <b>{info?.name ?? tableById(model, rows.table)?.name}</b>
            {rows.where && <button onClick={() => show(rows.table)}>Show all rows</button>}
            <span className="db-gap" />
            {steps.some((s) => s.rowsOf === info?.name) && <span className="hint">As they are, without the changes above</span>}
            <button onClick={() => (setRows(undefined), setLinked({}), requestAnimationFrame(() => canvas.current?.fit()))}>Close</button>
          </div>
          {info
            ? <RowsTab key={`${rows.table} ${rows.where}`} name={name} connection={connection} table={info} where={rows.where} dock={dock} onTable={showNamed} onRow={onRow} />
            : <div className="db-note">{steps.length ? "This table is new. Apply the changes to add rows." : "Reading…"}</div>}
        </div>
      )}
      {review && (
        <Review
          id={id}
          base={base}
          model={model}
          database={project.database}
          remote={project.remote}
          taken={project.migrations.map((m) => m.name)}
          onClose={() => setReview(false)}
          onDone={(n, took, file) => {
            setReview(false);
            changed(id);
            // After the effect above, which clears it.
            setTimeout(() => setDone({ text: `${n} ${n === 1 ? "change" : "changes"} applied in ${took} ms.`, file, undo: true }), 60);
          }}
        />
      )}
      {choosing && <Databases id={id} at={choosing} onChoose={choose} onClose={() => setChoosing(undefined)} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
