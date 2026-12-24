/** What a change of the tables does to the rows, and the migration that does it. Everything has an answer already. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createViewer } from "@brisa/parts/editor/viewer";
import { setting } from "@brisa/parts/settings/store";
import { failure, said } from "@brisa/parts/database/format";
import { liteApply, liteCheck, liteNames, today, type LiteProject } from "./api";
import { diff, firstAnswer, migrationOf, nameOf, schemaSql, tableById, type Field, type Model } from "./model";

type Checked = Awaited<ReturnType<typeof liteCheck>>;
type Props = { id: string; base: Model; model: Model; project: LiteProject; onDone: (steps: number, took: number, file: string) => void; onClose: () => void };

function Answer({ id, model, base, f, value, onChange }: { id: string; model: Model; base: Model; f: Field; value: string; onChange: (v: string) => void }) {
  const [names, setNames] = useState<{ id: string; name: string }[]>();
  const old = f.kind === "ref" ? tableById(base, f.ref) : undefined;
  useEffect(() => {
    if (old) void liteNames(id, old.name).then((all) => { setNames(all); if (!f.optional && all[0]) onChange(all[0].id); }, () => {});
  }, []);
  if (f.kind === "ref") {
    if (!old || names?.length === 0) return <span className="db-warn">{tableById(model, f.ref)?.name} has no rows yet. Let this be left empty.</span>;
    return <select value={value} onChange={(e) => onChange(e.target.value)}>{f.optional && <option value="">Empty</option>}{names?.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}</select>;
  }
  if (f.kind === "choice" || f.kind === "boolean") return <select value={value} onChange={(e) => onChange(e.target.value)}>{f.optional && <option value="">Empty</option>}{(f.options ?? ["false", "true"]).map((o) => <option key={o}>{o}</option>)}</select>;
  return <input type="text" spellCheck={false} value={value} placeholder={f.optional ? "Empty" : "An empty text"} onChange={(e) => onChange(e.target.value)} />;
}

export function Review({ id, base, model, project, onDone, onClose }: Props) {
  const steps = useMemo(() => diff(base, model), []);
  const [checked, setChecked] = useState<Checked>();
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(steps.flatMap((s) => (s.ask ? [[s.id, s.ask.optional ? "" : firstAnswer(s.ask.field)]] : []))));
  const [name, setName] = useState(() => nameOf(steps));
  const [tab, setTab] = useState<"migration" | "schema">("migration");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => void liteCheck(id, steps).then(setChecked, (e) => setError(said(failure(e)))), []);
  const { database, loose, views, triggers } = project, taken = project.migrations.map((m) => m.name), folder = project.paths.migrations;
  const own = project.options.before, backsUp = !project.copy && (own ? own === "on" : setting("database.sqlite.backupBeforeMigration"));
  // Values are only looked for where rows need them.
  const code = migrationOf(base, model, steps, answers, views, triggers);
  const number = String(1 + Math.max(0, ...taken.filter((n) => n.startsWith(today())).map((n) => Number(n.slice(12, 15))))).padStart(3, "0");
  const file = `${today()}--${number}--${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "change"}`;
  const text = tab === "migration" ? code : schemaSql(model, views, triggers);
  useEffect(() => createViewer(place.current!, "migration.sql", text), [text]);
  const stuck = steps.some((s) => s.ask?.field.kind === "ref" && !s.ask.field.optional && (checked?.[s.id]?.bad ?? 0) > 0 && !answers[s.id]);
  const loses = steps.filter((s) => s.loses && (checked?.[s.id]?.rows ?? 0) > 0);

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      const { took } = await liteApply(id, { name: file, code, places: Object.fromEntries(model.map((t) => [t.name, [t.x, t.y]])) });
      onDone(steps.length, took, loose ? "" : `${file}.sql`);
    } catch (e) {
      setError(`Nothing was changed. ${said(failure(e))}`);
      setBusy(false);
    }
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog kd-review" role="dialog" aria-label="Apply changes" tabIndex={-1} onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
        <strong>Apply {steps.length} {steps.length === 1 ? "change" : "changes"}</strong>
        <div className="kd-halves">
          <div className="kd-steps">
            {steps.map((s) => {
              const c = checked?.[s.id];
              return (
                <div key={s.id} className={`kd-step ${s.loses ? "loses" : ""}`}>
                  <code className={`kd-sign s${s.sign === "+" ? "add" : s.sign === "-" ? "del" : "mod"}`}>{s.sign}</code>
                  <div>
                    {s.text}
                    {c && c.rows > 0 && !s.ask && s.loses && <span className="hint">{c.rows} {c.rows === 1 ? "row" : "rows"}</span>}
                    {s.ask && c && c.bad > 0 && (
                      <label className="kd-ask">
                        <span className="hint">{s.ask.why}{c.values.length > 0 && `, such as ${c.values.map((v) => `"${v.length > 18 ? `…${v.slice(-6)}` : v}"`).join(", ")}`} ({c.bad} of {c.rows})</span>
                        <Answer id={id} model={model} base={base} f={s.ask.field} value={answers[s.id]} onChange={(v) => setAnswers((all) => ({ ...all, [s.id]: v }))} />
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="kd-code">
            <div className="db-bar" role="tablist">
              <button role="tab" aria-selected={tab === "migration"} onClick={() => setTab("migration")}>{loose ? "What it runs" : "Migration"}</button>
              <button role="tab" aria-selected={tab === "schema"} onClick={() => setTab("schema")}>All Tables After</button>
              <span className="db-gap" />
              {!loose && <input aria-label="Name of the migration" title={`${folder}/${file}.sql`} spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />}
            </div>
            <div ref={place} className="kd-source" />
          </div>
        </div>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <span className="hint kd-note">{loose && `This runs on ${database} itself, without a migration. `}{!backsUp ? `${loses.length ? "There is no backup of what is deleted. " : ""}All of it runs, or nothing.` : loses.length ? `${database} is backed up first, and you can undo this until the next change.` : `${database} is backed up first. All of it runs, or nothing.`}</span>
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary" autoFocus disabled={busy || !checked || stuck} onClick={() => void apply()}>{busy ? "Applying…" : "Apply"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
