/** What a change of the tables does to the rows, and the migration that does it. Everything has an answer already. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createViewer } from "@brisa/parts/editor/viewer";
import { failure, said } from "@brisa/parts/database/format";
import { krvApply, krvCheck, krvNames, krvPreview } from "./api";
import { diff, firstAnswer, migrationOf, nameOf, tableById, type Field, type Model, type Step } from "@brisa/core/krv/model";

type Checked = Awaited<ReturnType<typeof krvCheck>>;
type Props = { id: string; base: Model; model: Model; database: string; remote: boolean; /** Of the migrations. */ folder: string; /** The file with the tables. */ tables: string; taken: string[]; onDone: (steps: number, took: number, file: string) => void; onClose: () => void };

const today = () => { const d = new Date(), two = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

function Answer({ id, model, base, f, value, onChange }: { id: string; model: Model; base: Model; f: Field; value: string; onChange: (v: string) => void }) {
  const [names, setNames] = useState<{ id: string; name: string }[]>();
  const old = f.kind === "ref" ? tableById(base, f.ref) : undefined;
  useEffect(() => {
    if (old) void krvNames(id, old.name).then((all) => { setNames(all); if (!f.optional && all[0]) onChange(all[0].id); }, () => {});
  }, []);
  if (f.kind === "ref") {
    if (!old || names?.length === 0) return <span className="db-warn">{tableById(model, f.ref)?.name} has no rows yet. Let this be left empty.</span>;
    return <select value={value} onChange={(e) => onChange(e.target.value)}>{f.optional && <option value="">Empty</option>}{names?.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}</select>;
  }
  if (f.shape) return <span className="hint">{f.shape === "[]" ? "An empty list" : "Nothing in it"}</span>;
  if (f.kind === "choice" || f.kind === "boolean") return <select value={value} onChange={(e) => onChange(e.target.value)}>{f.optional && <option value="">Empty</option>}{(f.options ?? ["false", "true"]).map((o) => <option key={o}>{o}</option>)}</select>;
  return <input type={f.kind === "date" ? "date" : "text"} spellCheck={false} value={value} placeholder={f.optional ? "Empty" : f.kind === "date" ? "" : "An empty text"} onChange={(e) => onChange(e.target.value)} />;
}

export function Review({ id, base, model, database, remote, folder, tables, taken, onDone, onClose }: Props) {
  const steps = useMemo(() => diff(base, model), []);
  const [checked, setChecked] = useState<Checked>();
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(steps.flatMap((s) => (s.ask ? [[s.id, s.ask.optional ? "" : firstAnswer(s.ask.field)]] : []))));
  const [name, setName] = useState(() => nameOf(steps));
  const [tab, setTab] = useState<"migration" | "tables">("migration");
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The file comes first: what cannot be written there is told before anything else.
    void krvPreview(id, model).then(setSource).then(() => krvCheck(id, model)).then(setChecked, (e) => setError(said(failure(e))));
  }, []);
  // Without rows to change, the files are enough.
  const affects = (s: Step) => !!checked && (checked[s.id]?.rows ?? 0) > 0;
  const code = checked && steps.some((s) => affects(s) && (s.code || s.sign === "-" || /^Rename the table/.test(s.text))) ? migrationOf(base, model, steps, answers) : "";
  const number = String(1 + Math.max(0, ...taken.filter((n) => n.startsWith(today())).map((n) => Number(n.slice(12, 15))))).padStart(3, "0");
  const file = `${today()}--${number}--${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "change"}`;
  const shown = code ? tab : "tables";
  const text = shown === "migration" ? code : source;
  useEffect(() => (checked ? createViewer(place.current!, shown === "migration" ? "migration.ts" : "tables.ts", text) : undefined), [text, shown, !!checked]);
  const stuck = steps.some((s) => s.ask?.field.kind === "ref" && !s.ask.field.optional && (checked?.[s.id]?.bad ?? 0) > 0 && !answers[s.id]);
  const loses = steps.filter((s) => s.loses && affects(s));

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      const { took } = await krvApply(id, { model, name: file, code });
      onDone(steps.length, took, code ? `${file}.ts` : "");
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
              {code && <button role="tab" aria-selected={shown === "migration"} onClick={() => setTab("migration")}>Migration</button>}
              <button role="tab" aria-selected={shown === "tables"} onClick={() => setTab("tables")}>{tables}</button>
              <span className="db-gap" />
              {code ? <input aria-label="Name of the migration" title={`${folder}/${file}.ts`} spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} /> : <span className="hint">{checked && "No migration needed"}</span>}
            </div>
            <div ref={place} className="kd-source" />
          </div>
        </div>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <span className="hint kd-note">{remote ? "The database is remote, so no copy is made first and this cannot be undone." : loses.length ? `${database} is copied first, and you can undo this until the next change.` : "It is copied first, and nothing changes if a step fails."}</span>
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary" autoFocus disabled={busy || !checked || stuck} onClick={() => void apply()}>{busy ? "Applying…" : "Apply"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
