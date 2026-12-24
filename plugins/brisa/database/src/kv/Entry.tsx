/** One entry of Deno KV: its key and value as TypeScript, when it goes away, and the entries that belong to it. */
import { javascript } from "@codemirror/lang-javascript";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useMemo, useRef, useState } from "react";
import { baseActions } from "@brisa/parts/editor/keymap";
import { darcula } from "@brisa/parts/editor/theme";
import { size } from "@brisa/parts/http/body";
import { setting } from "@brisa/parts/settings/store";
import { failure, said } from "@brisa/parts/database/format";
import { changed, time } from "../krv/api";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { kvGet, kvRelated, kvSave, type KvFull, type KvRelated } from "./api";
import type { Open } from "./Keys";
import { keyOf, kindOf, shortKey, textOf, valueOf, type Kind } from "@brisa/core/kv/value";

type Draft = { key: string; value: string; expires: string; version: string | null };
/** What is written and not saved, so that another entry can be looked at meanwhile. */
export const drafts = new Map<string, Draft>();
export const isDraft = (id: string, key: string) => drafts.has(`${id} ${key}`);

const KINDS: Record<Kind, string> = { object: "Object", array: "Array", string: "Text", number: "Number", boolean: "Boolean", bigint: "Bigint", date: "Date", bytes: "Bytes", counter: "Counter", map: "Map", set: "Set", null: "Nothing", other: "Value" };
const LIMIT = 65536;
const HOUR = 3600000;
const STAYS: [string, number][] = [["In an hour", HOUR], ["In a day", 24 * HOUR], ["In a week", 168 * HOUR], ["In 30 days", 720 * HOUR]];
const local = (at: number) => time(at).replace(" ", "T");

type Props = {
  id: string;
  open: Open;
  locked: boolean;
  remote: boolean;
  onOpen: (next?: Open) => void;
  onFull: (full?: KvFull) => void;
  onDraft: () => void;
  onDelete: (key: string) => void;
  onDuplicate: (key: string) => void;
};

export function Entry({ id, open, locked, remote, onOpen, onFull, onDraft, onDelete, onDuplicate }: Props) {
  const isNew = open.value !== undefined, name = `${id} ${open.key}`;
  const [full, setFull] = useState<KvFull | null>();
  const [draft, setDraft] = useState<Draft | undefined>(() => (isNew ? { key: open.key, value: open.value!, expires: "", version: null } : drafts.get(name)));
  const [related, setRelated] = useState<KvRelated[]>([]);
  const [cut, setCut] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [seen, setSeen] = useState<{ at: number; value: string; version: string }[]>([]);
  const place = useRef<HTMLDivElement>(null), view = useRef<EditorView>(undefined), quiet = useRef(false);
  const saved: Draft | undefined = full ? { key: full.key, value: full.value, expires: full.expires === null ? "" : local(full.expires), version: full.version } : undefined;
  const now = draft ?? saved;
  const act = useRef({ save: () => {}, type: (_: string) => {} });

  const read = () => ask(id, kvGet(id, open.key)).then((value) => { setFull(value); onFull(value ?? undefined); }, (e) => setError(said(failure(e))));
  useEffect(() => {
    if (isNew) return onFull(undefined);
    const related = () => void kvRelated(id, open.key).then(({ found, cut }) => (setRelated(found), setCut(cut)), () => {});
    void read();
    related();
    const hear = (e: Event) => (e as CustomEvent).detail === id && (void read(), related());
    addEventListener("brisa:krv", hear);
    return () => removeEventListener("brisa:krv", hear);
  }, []);
  useEffect(() => { if (watching && full) setSeen((all) => (all[0]?.version === full.version ? all : [{ at: Date.now(), value: full.value, version: full.version }, ...all].slice(0, 20))); }, [watching, full?.version]);
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => !document.hidden && void read(), 1000);
    return () => (clearInterval(timer), setSeen([]));
  }, [watching]);

  /** What was written, unless it is as it was. */
  const edit = (part: Partial<Draft>) => {
    const next = { ...now!, ...part }, same = !isNew && saved && next.key === saved.key && next.value === saved.value && next.expires === saved.expires;
    setError("");
    setDraft(same ? undefined : next);
    if (!isNew) same ? drafts.delete(name) : drafts.set(name, next);
    onDraft();
  };
  const discard = () => { drafts.delete(name); setDraft(undefined); setError(""); onDraft(); if (isNew) onOpen(open.like ? { key: open.like } : undefined); };
  const wrong = useMemo(() => {
    if (!now) return "";
    try { keyOf(now.key); } catch (e) { return `Key: ${(e as Error).message}`; }
    try { valueOf(now.value); return ""; } catch (e) { return (e as Error).message; }
  }, [now?.key, now?.value]);
  const kind = useMemo(() => { try { return kindOf(valueOf(now!.value)); } catch { return full?.kind; } }, [now?.value, full]);
  const moved = !!draft && !isNew && !!full && draft.version !== full.version;
  const save = async (over = false) => {
    if (!draft || busy || wrong) return;
    setBusy(true);
    setError("");
    try {
      const { key } = await ask(id, kvSave(id, { old: isNew ? undefined : open.key, key: draft.key, value: draft.value, expires: !isNew && draft.expires === saved?.expires ? undefined : draft.expires ? +new Date(draft.expires) : null, version: over ? full!.version : draft.version }));
      drafts.delete(name);
      setDraft(undefined);
      if (isNew || key !== open.key) onOpen({ key });
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    } finally {
      setBusy(false);
    }
  };
  act.current = { save: () => void save(), type: (value) => value !== now?.value && edit({ value }) };

  useEffect(() => {
    if (!now || view.current || !place.current) return;
    view.current = new EditorView({
      parent: place.current,
      state: EditorState.create({
        doc: now.value,
        extensions: [
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (act.current.save(), true) }, { key: "Mod-s", run: () => (act.current.save(), true) }])),
          baseActions, basicSetup, javascript({ typescript: true }), darcula("value.ts"), EditorState.readOnly.of(locked), EditorView.lineWrapping,
          EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
          EditorView.updateListener.of((u) => u.docChanged && !quiet.current && act.current.type(u.state.doc.toString())),
        ],
      }),
    });
  }, [!now]);
  useEffect(() => () => view.current?.destroy(), []);
  useEffect(() => {
    const editor = view.current, text = editor?.state.doc.toString();
    if (!editor || !now || text === now.value) return;
    quiet.current = true;
    editor.dispatch({ changes: { from: 0, to: text!.length, insert: now.value } });
    quiet.current = false;
  }, [now?.value]);
  const language = useMemo(() => javascript(), []);

  if (full === null && !draft) return <div className="db-note">There is no entry {open.key} any more.</div>;
  if (!now) return error ? <div className="db-error">{error}</div> : <div className="db-note">Reading…</div>;
  const index = related.filter((r) => r.index), others = related.filter((r) => !r.index);
  return (
    <div className="kc">
      <div className="kc-half kv-main">
        <div className="db-bar kv-find">
          <code className="hint">key</code>
          <SqlField label="Key" hint='As ["users", "ana"]' value={now.key} language={language} file="part.ts" onChange={(key) => key !== now.key && !locked && edit({ key })} onEnter={() => void save()} />
          {draft
            ? <><button onClick={discard}>{isNew ? "Cancel" : "Discard"}</button><button className="main" disabled={busy || !!wrong || moved} onClick={() => void save()}>{busy ? "Saving…" : isNew ? "Add" : "Save"}</button></>
            : <><button disabled={locked} onClick={() => onDuplicate(open.key)}>Duplicate</button><button disabled={locked} onClick={() => onDelete(open.key)}>Delete…</button></>}
        </div>
        {moved && (
          <div className="krv-pending">
            <span>Something else changed this entry while you were writing.</span>
            <div className="kd-buttons"><button className="db-button" onClick={discard}>Take Theirs</button><button className="db-button" disabled={busy || !!wrong} onClick={() => void save(true)}>Save Mine</button></div>
          </div>
        )}
        {(error || (draft && wrong)) && <div className="db-error">{error || wrong}</div>}
        <div ref={place} className="kc-editor" />
      </div>
      <div className="kv-about">
        <dl>
          <dt>Kind</dt><dd>{kind ? KINDS[kind] : ""}</dd>
          {full && <><dt>Size</dt><dd title="Deno KV takes values of up to 64 KiB">{size(full.size)} <span className="hint">of 64 KiB</span><span className="kv-meter"><i style={{ width: `${Math.max(1, Math.min(100, full.size / LIMIT * 100))}%` }} data-full={full.size > LIMIT * 0.8 || undefined} /></span></dd></>}
          <dt>Expires</dt>
          <dd>
            <select aria-label="Expires" disabled={locked} value={now.expires ? "at" : ""} onChange={(e) => edit({ expires: e.target.value === "" ? "" : e.target.value === "at" ? local(Date.now() + 24 * HOUR) : local(Date.now() + Number(e.target.value)) })}>
              <option value="">{remote && !isNew ? "Not known" : "Never"}</option>
              {STAYS.map(([label, ms]) => <option key={ms} value={ms}>{label}</option>)}
              <option value="at">At a time…</option>
            </select>
            {now.expires && <input type="datetime-local" aria-label="Time" disabled={locked} value={now.expires} onChange={(e) => e.target.value && edit({ expires: e.target.value })} />}
            {remote && !isNew && <span className="hint kv-why">A remote database does not tell. Saving without a time here keeps the entry for good.</span>}
          </dd>
          {full && <><dt>Version</dt><dd className="kv-version" title="versionstamp">{full.version.replace(/^0+/, "") || "0"}</dd></>}
        </dl>
        {full?.image && <img src={full.image} alt="The bytes as an image" />}
        {!isNew && (
          <>
            <h4>Its id is also in {related.length > 0 && <span className="hint">{related.length}</span>}</h4>
            {related.length === 0 && <p className="hint">{cut ? "None was found, but this database is too big to read all of it." : "No other entry."}</p>}
            {index.map((r) => <Related key={r.key} own={open.key} r={r} onOpen={() => onOpen({ key: r.key })} what="finds it" />)}
            {others.slice(0, 8).map((r) => <Related key={r.key} own={open.key} r={r} onOpen={() => onOpen({ key: r.key })} what={r.where} />)}
            {others.length > 8 && <p className="hint">And {others.length - 8}{cut && "+"} more.</p>}
            <h4>Watch <input type="checkbox" aria-label="Watch" checked={watching} onChange={(e) => setWatching(e.target.checked)} /></h4>
            {!watching && <p className="hint">Shows each change that your app makes, as it happens.</p>}
            {watching && seen.map((s, i) => <div key={s.version} className="kv-seen"><span className="hint">{new Date(s.at).toLocaleTimeString("en-US", { hour12: false })}</span> <code>{textOf(valueOf(s.value))}</code>{i === seen.length - 1 && <span className="hint"> at first</span>}</div>)}
          </>
        )}
        {isNew && open.like && <p className="hint">Made like <button className="krv-link kd-inline" onClick={() => onOpen({ key: open.like! })}>{shortKey(open.like)}</button>{open.key.includes('""') ? ". Give it an id." : ", with a new id."} Entries that find it, such as those by email, are added with it.</p>}
      </div>
    </div>
  );
}

const Related = ({ r, own, what, onOpen }: { r: KvRelated; own: string; what: string; onOpen: () => void }) => (
  <div className="kv-related"><button className="krv-link" title={r.key} onClick={onOpen}>{shortKey(r.key.replace(textOf(keyOf(own).at(-1)), (id) => (id.length > 20 ? "…" : id)))}</button><span className="hint">{what}</span></div>
);
