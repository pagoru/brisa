/** The project's Deno KRV tables as a diagram, with their rows or calls below it, and the migrations that its changes need. It is the `krv` folder of the project. */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ask as confirm } from "../../dialog";
import { ContextMenu, type MenuAt } from "../../git/popups";
import { chevron, redoIcon, undoIcon } from "../../icons";
import { useProject } from "../../project";
import { setting } from "../../settings/store";
import { changed, folderOf, krvAdopt, krvDefault, krvMigrate, krvPlace, krvProject, krvRefs, krvSet, krvUndo, time, whereOf, type KrvProject, type KrvAnswer, type KrvRowData, type KrvTableInfo } from "./api";
import { Canvas, type CanvasApi, type Selected } from "./Canvas";
import { Code, type Added } from "./Code";
import { openFileOf } from "./Databases";
import { Inspector } from "./Inspector";
import { RowsTab } from "./Rows";
import { arrange, diff, field, keyField, links, newTable, singular, spot, STARTERS, tableById, uid, type Field, type Model, type Table } from "../../../core/krv/model";
import { Review } from "./Review";
import { keys } from "./RowPanel";
import { callsOf } from "./snippets";
import { fail } from "./use";

/** What the list, or another tab, asks to show. */
export type Wanted = { turn: number; table?: string; where?: string; call?: string; /** Its settings. */ options?: boolean };
type Props = {
  id: string;
  /** Only the rows or the code, without the diagram. */
  data: boolean;
  /** Whether the rows or the code show below the tables. */
  bottom: boolean;
  onBottom: (open: boolean) => void;
  project: KrvProject;
  tables?: KrvTableInfo[];
  wanted?: Wanted;
  onChoose: (id: string) => void;
  onDraft: (count: number) => void;
  /** Makes the database that the project has none of yet. */
  onSetup: () => void;
};

/** `orders.items`, or `orders_2` when there is one. */
const free = (m: Model, name: string) => { let n = name, i = 2; while (m.some((t) => t.name === n)) n = `${name}_${i++}`; return n; };
const freeField = (t: Table, name: string) => { let n = name, i = 2; while (t.fields.some((f) => f.name === n)) n = `${name}${i++}`; return n; };

export function Diagram({ id, data, bottom, onBottom, project, tables, wanted, onChoose, onDraft, onSetup }: Props) {
  const name = `krv:${id}`;
  const { openFile, root } = useProject();
  const fresh = project.suggested || setting("database.krv.file");
  const base = project.model;
  const [past, setPast] = useState<Model[]>([]);
  const [future, setFuture] = useState<Model[]>([]);
  const [model, setModel] = useState(base);
  const [selected, setSelected] = useState<Selected>();
  const [naming, setNaming] = useState<string>();
  /** The rows asked for. Until then, those of the first table. */
  const [asked, setRows] = useState<{ table: string; where: string }>();
  /** Selected to see its rows, not to change it. */
  const [quiet, setQuiet] = useState(false);
  /** What is below the tables. */
  const [kind, setKind] = useState<"rows" | "code">("rows");
  const below = bottom || data ? kind : undefined;
  const setBelow = (to: "rows" | "code") => { setKind(to); if (!below) onBottom(true); };
  const [call, setCall] = useState<string>();
  const [added, setAdded] = useState<Added>();
  const [used, setUsed] = useState<KrvAnswer["used"]>({});
  const [linked, setLinked] = useState<Record<string, number>>({});
  const [review, setReview] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [done, setDone] = useState<{ text: string; file: string; undo: boolean }>();
  const [running, setRunning] = useState(false);
  const [height, setHeight] = useState(40);
  const canvas = useRef<CanvasApi>(null);
  const card = useRef<HTMLDivElement>(null);
  for (const t of tables ?? []) keys[t.name] = t.fields.find((f) => f.key)?.name ?? "id";
  const rows = asked && tableById(model, asked.table) ? asked : model[0] && { table: model[0].id, where: "" };
  const pending = project.migrations.filter((m) => m.at === null), behind = pending.length > 0 || project.changed.length > 0;
  /** The project is here, but no database of it yet. */
  const none = !project.database;
  const locked = behind || none || project.loose || project.options.readOnly;
  const steps = useMemo(() => diff(base, model), [base, model]);

  // Applied, undone or pulled: the files are the truth again.
  useEffect(() => { setModel(base); setPast([]); setFuture([]); }, [JSON.stringify(base.map((t) => ({ ...t, x: 0, y: 0 })))]);
  useEffect(() => { onDraft(steps.length); }, [steps.length]);
  useEffect(() => () => onDraft(0), []);
  useEffect(() => {
    if (!wanted || !tables) return;
    if (wanted.table) showNamed(wanted.table, wanted.where ?? "");
    if (wanted.call !== undefined) setCall(wanted.call), setBelow("code");
  }, [wanted?.turn, !tables]);

  const change = (next: Model) => {
    if (locked) return fail({ kind: "message", message: project.options.readOnly ? `${project.database} is read only. Its Settings change that.` : none ? "Choose a database first." : project.loose ? `${project.database} is not of this project, so its tables stay as they are.` : "Run what is pending first, so the tables and the rows match." });
    const fixed = model.find((t) => t.fixed && JSON.stringify({ ...t, x: 0, y: 0 }) !== JSON.stringify({ ...tableById(next, t.id), x: 0, y: 0 }));
    if (fixed) return fail({ kind: "message", message: `${fixed.name}: ${fixed.fixed}` });
    setPast([...past, model]);
    setFuture([]);
    setModel(next);
    setDone(undefined);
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
    setQuiet(true);
    setRows({ table, where });
    setBelow("rows");
    setLinked({});
    requestAnimationFrame(() => fit(table));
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
  /** Asks which call, and adds it to the code. */
  const toCode = async (table: string, x: number, y: number) => {
    const info = tables?.find((t) => t.name === tableById(base, table)?.name);
    if (!info) return fail({ kind: "message", message: "This table is new. Apply the changes to call it." });
    const over = document.elementFromPoint(x, y)?.closest(".cm-content") ? { x, y } : {};
    setMenu({ x, y, items: (await callsOf(id, info)).map(({ label, text }) => ({ label, run: () => (setBelow("code"), setAdded({ text, turn: Date.now(), ...over })) })) });
  };
  const tidy = () => { const next = arrange(model); setModel(next); place(next); requestAnimationFrame(() => canvas.current?.fit()); };
  const discard = async () => {
    if (steps.length > 2 && !await confirm(`Discard ${steps.length} changes of the tables?`, { title: "Tables", kind: "warning", okLabel: "Discard" })) return;
    change(base);
    setSelected(undefined);
  };
  const run = async () => {
    if (project.remote && !await confirm(`${project.database} is not copied first, so a migration that fails halfway stays that way. Run ${pending.length === 1 ? pending[0].name : pending.length ? `${pending.length} migrations` : "it"}?`, { title: "Tables", kind: "warning", okLabel: "Run" })) return;
    setRunning(true);
    await krvMigrate(id).catch(fail);
    setRunning(false);
    changed(id);
  };
  const history = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...[...project.migrations].reverse().map((m) => ({ label: m.name, hint: m.at ? time(m.at) : m.at === 0 ? "off" : "pending", run: () => openFile(`${root}/${m.file}`) })),
      ...(project.migrations.length ? ["separator" as const] : []),
      ...(project.main || project.remote || none || project.loose ? [] : [{ label: `Use ${project.database} in the App Too`, run: () => void krvDefault(id).then(() => changed(id), fail) }]),
      { label: `Open ${project.paths.tables.split("/").at(-1)}`, run: () => openFile(`${root}/${project.paths.tables}`) },
      { label: "Open diagram.json", run: () => openFile(`${root}/${folderOf(project.paths.tables)}diagram.json`) },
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
  const info = rows && tables?.find((t) => t.name === tableById(base, rows.table)?.name);
  return (
    <div className="database kd" ref={card} tabIndex={-1} onKeyDown={onKey}>
      {!data && <div className="db-bar kd-bar">
        <button disabled={locked} title="Or double click an empty place" onClick={() => { const at = canvas.current?.middle() ?? { x: 0, y: 0 }; create(Math.round(at.x / 10) * 10, Math.round(at.y / 10) * 10); }}>New Table</button>
        <button className="kd-small" title="Undo" aria-label="Undo" disabled={!past.length} onClick={back}>{undoIcon}</button>
        <button className="kd-small" title="Redo" aria-label="Redo" disabled={!future.length} onClick={again}>{redoIcon}</button>
        <button disabled={!model.length} onClick={tidy}>Arrange</button>
        <button className="kd-history" onClick={history}>{project.migrations.length === 1 ? "1 migration" : `${project.migrations.length || "No"} migrations`} {chevron(true)}</button>
        {project.environments.all.length > 0 && (
          <select aria-label="Environment" title="Which migrations this database has. The project has a list for each" value={project.environments.now} onChange={(e) => void krvSet(id, { environment: e.target.value }).then(() => changed(id), fail)}>
            {!project.environments.now && <option value="">Environment</option>}
            {project.environments.all.map((name) => <option key={name}>{name}</option>)}
          </select>
        )}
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
        {!below && <button data-code title="Calls on these tables. Drop a table here to call it" onClick={() => setBelow("code")}>Code</button>}
      </div>}
      {none && (
        <div className="krv-pending">
          <span>These are the project's tables. There is no database for them on this computer yet.</span>
          <div className="kd-buttons">
            <button className="db-button" onClick={() => void openFileOf(root, onChoose)}>Open File…</button>
            <button className="db-button main" onClick={onSetup}>Create {fresh}…</button>
          </div>
        </div>
      )}
      {project.loose && (
        <div className="krv-pending">
          <span>{project.own ? `${project.database} has other tables than this project. They were worked out from its rows.` : `These tables were worked out from the rows of ${project.database}.`}</span>
          {!project.own && <button className="db-button main" onClick={() => void krvAdopt(id).then(() => changed(id), fail)}>Use in This Project</button>}
        </div>
      )}
      {behind && !none && !project.loose && (
        <div className="krv-pending">
          <span>
            {pending.length > 0
              ? `The project's tables are newer than this database: ${pending.length === 1 ? "one migration" : `${pending.length} migrations`} to run. ${pending.map((m) => m.name.replace(/^[\d-]+--\d+-*/, "")).join(", ")}`
              : `The project's tables changed since this database was opened last: ${project.changed.join(", ")}. Run checks the rows and builds the indexes, as the app does when it starts.`}
          </span>
          <button className="db-button" disabled={running || project.options.readOnly} onClick={() => void run()}>{running ? "Running…" : "Run"}</button>
        </div>
      )}
      <div className="kd-top" style={data ? { display: "none" } : undefined}>
        <div className="kd-view">
          <Canvas
            api={canvas}
            model={model}
            base={base}
            counts={none ? undefined : counts}
            linked={linked}
            used={used}
            onCode={(t, x, y) => void toCode(t, x, y)}
            validators={project.validators}
            selected={selected}
            naming={naming}
            onSelect={(s, held) => { setSelected(s); setQuiet(!!held && (!selected || quiet)); if (s && below === "rows" && rows && tableById(base, s.table) && s.table !== rows.table) setRows({ table: s.table, where: "" }), setLinked({}); }}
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
              <span className="hint">They are kept in the project, as code.</span>
              <button className="main" onClick={() => create(0, 0)}>New Table</button>
              <span className="hint">Or start from</span>
              <div className="db-buttons"><button onClick={() => void openFileOf(root, onChoose)}>A Database File…</button>{Object.entries(STARTERS).map(([label, make]) => <button key={label} onClick={() => { change(make()); requestAnimationFrame(() => canvas.current?.fit()); }}>{label}</button>)}</div>
            </div>
          )}
          {model.length > 1 && !locked && !selected && <span className="hint kd-tip">Drag the dot of a table onto another to relate them, or a table onto Code to call it. Double click an empty place for a new one.</span>}
          <div className="kd-zoom">
            <button title="Smaller" aria-label="Smaller" onClick={() => canvas.current?.zoom(1 / 1.2)}>−</button>
            <button title="Bigger" aria-label="Bigger" onClick={() => canvas.current?.zoom(1.2)}>+</button>
            <button onClick={() => canvas.current?.fit()}>Show All</button>
          </div>
          {done && (
            <div className="kd-done" role="status">
              <span>{done.text}</span>
              {done.file && <button onClick={() => openFile(`${root}/${project.paths.migrations}/${done.file}`)}>Open Migration</button>}
              {done.undo && project.undo && <button onClick={() => void krvUndo(id).then(() => { changed(id); setDone({ text: "Undone. The files and the rows are as before.", file: "", undo: false }); }, fail)}>Undo</button>}
              <button aria-label="Close" onClick={() => setDone(undefined)}>×</button>
            </div>
          )}
        </div>
        {selected && !locked && !quiet && (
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
      {below && (
        <div className="kd-data" style={data ? { flex: 1, borderTop: 0 } : { height: `${height}%` }}>
          {!data && <div className="kd-edge" onPointerDown={resize} />}
          <div className="db-bar kd-below" role="tablist">
            <button role="tab" aria-selected={below === "rows"} onClick={() => setBelow("rows")}>{data ? "Rows" : rows ? `Rows of ${info?.name ?? tableById(model, rows.table)?.name}` : "Rows"}</button>
            <button role="tab" data-code aria-selected={below === "code"} onClick={() => setBelow("code")}>Code</button>
            {data && below === "rows" && base.length > 0 && (
              <select aria-label="Table" value={rows && tableById(base, rows.table) ? rows.table : ""} onChange={(e) => show(e.target.value)}>
                {base.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
            {below === "rows" && rows?.where && <button onClick={() => show(rows.table)}>Show all rows</button>}
            <span className="db-gap" />
            {below === "rows" && steps.some((s) => s.rowsOf === info?.name) && <span className="hint">As they are, without the changes above</span>}
            {!data && <button onClick={() => onBottom(false)}>Close</button>}
          </div>
          <div className="db-part" hidden={below !== "rows"}>
            {info && !none
              ? <RowsTab key={`${rows!.table} ${rows!.where}`} id={id} name={name} table={info} where={rows!.where} onTable={showNamed} onRow={onRow} onCode={(text) => (setBelow("code"), setAdded({ text, turn: Date.now() }))} />
              : <div className="db-note">{none ? "There is no database yet." : !rows ? "The rows of the tables show here." : steps.length ? "This table is new. Apply the changes to add rows." : "Reading…"}</div>}
          </div>
          {below === "code" && <Code id={id} name={`${name}:code`} project={project} tables={tables ?? []} call={call} added={added} onCall={setCall} onUsed={setUsed} />}
        </div>
      )}
      {review && (
        <Review
          id={id}
          base={base}
          model={model}
          database={project.database}
          remote={project.remote}
          folder={project.paths.migrations}
          tables={project.paths.tables.split("/").at(-1)!}
          taken={project.migrations.map((m) => m.name)}
          onClose={() => setReview(false)}
          onDone={(n, took, file) => {
            setReview(false);
            changed(id);
            setDone({ text: `${n} ${n === 1 ? "change" : "changes"} applied in ${took} ms.`, file, undo: true });
          }}
        />
      )}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
