/** The entries of a Deno KV database under a prefix, and below them the one that is open or the calls. */
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import type { CompletionContext } from "@codemirror/autocomplete";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ask as confirm, message } from "@brisa/parts/dialog";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { size } from "@brisa/parts/http/body";
import type { Rows } from "@brisa/parts/database/api";
import { counted, edited, type Edits } from "../edits";
import { failure, said } from "@brisa/parts/database/format";
import { Grid } from "../Grid";
import { changed, rootOf, time } from "../krv/api";
import { fail } from "../krv/use";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { kvCells, kvChoose, kvClear, kvCount, kvDraft, kvList, kvTree, textOfRows, type KvEntries, type KvEntry, type KvFull, type KvInfo, type KvNode, type KvPage } from "./api";
import { Code, type Added } from "./Code";
import { DeleteDialog } from "./Delete";
import { drafts, Entry, isDraft } from "./Entry";
import { callsOf, listOf } from "./snippets";
import { keyOf, shortKey, textOf } from "@brisa/core/kv/value";

/** What the list, or another tab, asks to show. */
export type Wanted = { turn: number; prefix?: string; key?: string; call?: string; /** A new entry there. */ add?: boolean; /** Its settings. */ options?: boolean };
type Props = {
  id: string;
  project: KvInfo;
  nodes: KvNode[];
  wanted?: Wanted;
  bottom: boolean;
  onBottom: (open: boolean) => void;
  onChoose: (id: string) => void;
  onPrefix: (prefix: string) => void;
  /** Makes one, by its setup. */
  onNew: () => void;
};
export type Open = { key: string; /** It is not there yet. */ value?: string; like?: string };
const KEY = "\u0000key", VALUE = "\u0000value", EXPIRES = "\u0000expires", SIZE = "\u0000size";

export function Keys({ id, project, nodes, wanted, bottom, onBottom, onChoose, onPrefix, onNew }: Props) {
  const [page, setPage] = useState<KvPage>({ prefix: "", filter: "", reverse: false, offset: 0 });
  const [prefix, setPrefix] = useState("");
  const [filter, setFilter] = useState("");
  const [found, setFound] = useState<{ page: KvPage; value: KvEntries }>();
  const [columns, setColumns] = useState(true);
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Open>();
  const [full, setFull] = useState<KvFull>();
  const [deleting, setDeleting] = useState<string[]>();
  const [kind, setKind] = useState<"entry" | "code">("entry");
  const [call, setCall] = useState<string>();
  const [added, setAdded] = useState<Added>();
  const [menu, setMenu] = useState<MenuAt>();
  const [height, setHeight] = useState(48);
  const [, draw] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const none = !project.database;

  const read = async () => {
    if (none) return;
    const mine = ++turn.current;
    setBusy(true);
    try {
      const value = await ask(id, kvList(id, page));
      if (mine !== turn.current) return;
      setFound({ page, value });
      setError("");
      setOpen((now) => now ?? (value.entries[0] && { key: value.entries[0].key }));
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

  const go = (part: Partial<KvPage>) => {
    const next = { ...page, prefix: prefix.trim(), filter: filter.trim(), offset: 0, ...part };
    // A list that is still on its way would open its own first entry.
    turn.current++;
    setPrefix(next.prefix);
    setFilter(next.filter);
    setPage(next);
    onPrefix(next.prefix);
  };
  const setBelow = (to: "entry" | "code") => { setKind(to); if (!bottom) onBottom(true); };
  const show = (key: string) => (setOpen({ key }), setBelow("entry"));
  /** Shows the entries of a prefix, with the first one open. */
  const enter = (to: string) => (setOpen(undefined), go({ prefix: to, filter: "" }));
  const create = async (at = page.prefix, like?: string) => {
    try {
      const draft = await kvDraft(id, at || "[]", like);
      setOpen({ key: draft.key, value: draft.value, like: draft.like });
      setBelow("entry");
    } catch (e) {
      fail(e);
    }
  };
  const clear = async (at: string) => {
    const count = await kvCount(id, at).catch(() => null);
    if (!await confirm(`Delete ${count === null ? "all" : `the ${count}`} entries that begin with ${at}? ${project.remote ? "It is remote, so there is no backup of them." : project.copy ? "It is a copy: the database it was made from is not touched." : "The database is backed up first."}`, { title: "Database", kind: "warning", okLabel: "Delete" })) return;
    await kvClear(id, at).then((n) => (setOpen(undefined), changed(id), message(`${n} ${n === 1 ? "entry" : "entries"} deleted.${project.remote || project.copy ? "" : " Backups has the database as it was."}`, { title: "Database" })), fail);
  };
  useEffect(() => {
    if (!wanted) return;
    if (wanted.prefix !== undefined && !wanted.add) enter(wanted.prefix);
    if (wanted.key) show(wanted.key);
    if (wanted.add) enter(wanted.prefix ?? ""), void create(wanted.prefix);
    if (wanted.call !== undefined) setCall(wanted.call), setBelow("code");
  }, [wanted?.turn]);

  const list = found?.value.entries ?? [], locked = !!found?.value.fixed;
  const parts = useMemo(() => { try { return keyOf(found?.page.prefix ?? "", true); } catch { return []; } }, [found]);
  const some = list.some((e) => e.fields) && parts.length > 0;
  const asColumns = some && columns;
  const rows = useMemo<Rows | undefined>(() => {
    if (!found) return;
    const all = asColumns ? [...new Set(list.flatMap((e) => Object.keys(e.fields ?? {})))] : [];
    // The key says it already.
    const same = all.filter((n) => list.every((e) => e.rest === e.fields?.[n]?.text)), names = all.filter((n) => !same.includes(n)), whole = !asColumns || list.some((e) => !e.fields), dying = list.some((e) => e.expires !== null);
    const at = (e: KvEntry, n: string) => { const f = e.fields?.[n]; return !f ? null : f.cut ? f.text : f.kind === "date" ? time(+new Date(/"(.*)"/.exec(f.text)?.[1] ?? NaN)) : f.kind === "string" ? JSON.parse(f.text) as string : f.text; };
    // A remote one does not tell when entries expire, so a change here would keep them for good without a word.
    const plain = (n: string) => !project.remote && list.every((e) => !e.fields?.[n] || !e.fields[n].cut && /^(string|number|boolean|bigint)$/.test(e.fields[n].kind));
    return {
      columns: [
        { name: KEY, title: "key", number: false, editable: false, hint: same.length ? `and ${same.join(", ")}` : parts.length ? `after ${shortKey(textOf(parts))}` : undefined },
        ...names.map((n) => ({ name: n, number: list.every((e) => !e.fields?.[n] || e.fields[n].kind === "number"), editable: plain(n), hint: found.value.indexes[n] ? `→ ${found.value.indexes[n]}` : undefined })),
        ...(whole ? [{ name: VALUE, title: "value", number: false, editable: false }] : []),
        ...(dying ? [{ name: EXPIRES, title: "expires", number: false, editable: false }] : []),
        { name: SIZE, title: "size", number: false, editable: false },
      ],
      rows: list.map((e) => [e.rest, ...names.map((n) => at(e, n)), ...(whole ? [e.fields && asColumns ? null : e.value] : []), ...(dying ? [e.expires === null ? "never" : time(e.expires)] : []), size(e.size)]),
      keys: list.map((e) => e.key), more: found.value.more, affected: null, took: found.value.took, fixed: found.value.fixed,
    };
  }, [found, asColumns]);

  const dirty = Object.keys(edits).length > 0;
  const save = async () => {
    try {
      await ask(id, kvCells(id, Object.entries(edits).map(([key, cells]) => ({ key, version: list.find((e) => e.key === key)?.version ?? "", cells: Object.fromEntries(Object.entries(cells).map(([n, e]) => [n, e.value])) }))));
      setEdits({});
      setError("");
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    }
  };
  const nodesNow = useRef(nodes);
  nodesNow.current = nodes;
  const language = useMemo(() => [
    javascript(),
    javascriptLanguage.data.of({
      // The next part, from those that there are.
      autocomplete: async (c: CompletionContext) => {
        const typed = c.state.sliceDoc(0, c.pos), cut = typed.lastIndexOf(",");
        let at = "[]";
        try { if (cut > 0) at = textOf(keyOf(`${typed.slice(0, cut)}]`, true)); } catch { return null; }
        const { nodes } = at === "[]" ? { nodes: nodesNow.current } : await kvTree(id, at);
        return { from: 0, to: c.state.doc.length, filter: false, options: nodes.filter((n) => n.prefix.slice(0, -1).startsWith(typed.trim().replace(/[\]"]+$/, "")) || !typed.trim()).slice(0, 50).map((n) => ({ label: n.prefix, type: "class", detail: `${n.count}` })) };
      },
    }),
  ], [id]);
  const values = useMemo(() => javascript(), []);
  const toCode = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect(), use = (text: string) => (setBelow("code"), setAdded({ text, turn: Date.now() }));
    const one = kind === "entry" && open && !open.value ? full : undefined;
    setMenu({ x: r.left - 100, y: r.bottom + 4, items: callsOf(page.prefix, page.reverse, one).map(({ label, text }) => ({ label, run: () => use(page.filter && label === "List These Entries" ? `const found = await Array.fromAsync(${listOf(page.prefix, page.reverse).slice(0, -1)});\nfound.filter(({ key, value }) => ${page.filter});` : text) })) });
  };
  const resize = (e: PointerEvent) => {
    e.preventDefault();
    const box = card.current!.getBoundingClientRect();
    const move = (to: globalThis.PointerEvent) => setHeight(Math.min(80, Math.max(20, ((box.bottom - to.clientY) / box.height) * 100)));
    addEventListener("pointermove", move);
    addEventListener("pointerup", () => removeEventListener("pointermove", move), { once: true });
  };

  if (none) return (
    <div className="kd-empty kv-none">
      <b>No database yet</b>
      <span className="hint">{project.app} opens {project.suggested || "the one that Deno keeps for this project"}, which is not on this computer yet.</span>
      <div className="db-buttons">
        <button className="main" onClick={project.suggested ? onNew : () => void kvChoose(rootOf(id), { own: true }).then((made) => (changed(made), onChoose(made)), fail)}>{project.suggested ? `Create ${project.suggested}…` : "Create It"}</button>
      </div>
    </div>
  );
  const from = found?.page.offset ?? 0;
  const bar = (
    <>
      <button disabled={busy || from === 0} onClick={() => setPage({ ...page, offset: Math.max(0, from - 100) })}>Previous</button>
      <button disabled={busy || !found?.value.more} onClick={() => setPage({ ...page, offset: from + 100 })}>Next</button>
      <span className="hint">{list.length > 0 && `${from + 1}–${from + list.length}, `}{found && `${found.value.took} ms`}</span>
      <span className="db-gap" />
      {dirty
        ? <><span className="hint">{counted(edits)}</span><button onClick={() => (setEdits({}), setError(""))}>Discard</button><button className="main" onClick={() => void save()}>Save Changes</button></>
        : locked && <span className="hint db-cut">{found!.value.fixed}</span>}
    </>
  );
  return (
    <div className="database kd" ref={card}>
      <div className="db-bar kv-crumbs">
        <button aria-current={!parts.length || undefined} onClick={() => enter("")}>All entries</button>
        {parts.map((p, i) => (
          <span key={i} className="kv-crumb">
            <span className="hint">›</span>
            <button aria-current={i === parts.length - 1 || undefined} onClick={() => enter(textOf(parts.slice(0, i + 1)))}>{typeof p === "string" ? p : textOf(p)}</button>
          </span>
        ))}
        <span className="db-gap" />
        {some && <label className="db-live" title="The values here are objects"><input type="checkbox" checked={columns} onChange={(e) => (setColumns(e.target.checked), setEdits({}))} /> Fields as columns</label>}
        <button disabled={locked} onClick={() => void create()}>New Entry</button>
        <button className="kv-danger" disabled={locked || !parts.length || !list.length} onClick={() => void clear(textOf(parts))}>Delete All…</button>
      </div>
      <form className="db-bar kv-find" onSubmit={(e) => (e.preventDefault(), go({}))}>
        <code className="hint">prefix</code>
        <SqlField label="Prefix" hint='As ["users"]' value={prefix} language={language} file="part.ts" onChange={setPrefix} onEnter={() => go({})} />
        <code className="hint">filter</code>
        <SqlField label="Filter" hint="As value.total > 50" value={filter} language={values} file="part.ts" onChange={setFilter} onEnter={() => go({})} />
        <label className="db-live" title="Deno KV sorts by key"><input type="checkbox" checked={page.reverse} onChange={(e) => go({ reverse: e.target.checked })} /> Last first</label>
        <button>{prefix.trim() === page.prefix && filter.trim() === page.filter ? "Reload" : "Apply"}</button>
        <button type="button" title="The same as a call, to go on from there" onClick={toCode}>To Code</button>
      </form>
      {error && <div className="db-error">{error}</div>}
      {rows && !list.length
        ? <div className="db-part"><div className="db-note">{page.filter ? "No entry fits." : page.prefix ? <>Nothing begins with <code>{page.prefix}</code>.</> : <>This database is empty. <button className="krv-link kd-inline" onClick={() => void create()}>Add an entry</button></>}</div></div>
        : rows
        ? (
          <Grid
            id={id}
            name={`kv:${id}`}
            rows={rows}
            page={found!.page}
            first={from}
            bar={bar}
            empty="undefined"
            toText={textOfRows(rows)}
            mark={(i) => `${open?.key === rows.keys[i] ? "kv-open" : ""}${isDraft(id, rows.keys[i]) ? " kv-draft" : ""}`}
            onCursor={(i) => { if (i !== undefined && rows.keys[i]) setOpen({ key: rows.keys[i] }), setKind("entry"); }}
            more={(i) => {
              const e = list[i], own = keyOf(e.key);
              return [
                { label: "Open Entry", run: () => show(e.key) },
                ...(own.length > parts.length + 1 ? [{ label: `Go to ${textOf(own.slice(0, parts.length + 1))}`, run: () => enter(textOf(own.slice(0, parts.length + 1))) }] : []),
                { label: "Copy Key", run: () => void navigator.clipboard.writeText(e.key) },
                { label: "Duplicate", disabled: locked, run: () => void create(textOf(own.slice(0, -1)), e.key) },
                { label: "Delete Entry…", disabled: locked, run: () => setDeleting([e.key]) },
              ];
            }}
            editing={locked || !asColumns ? undefined : { edits, hold: async () => {}, change: (row, column, old, edit) => setEdits((all) => edited(all, row, column, old, edit)), typing: () => {} }}
          />
        )
        : <div className="db-grid" />}
      {bottom && (
        <div className="kd-data" style={{ height: `${height}%` }}>
          <div className="kd-edge" onPointerDown={resize} />
          <div className="db-bar kd-below" role="tablist">
            <button role="tab" aria-selected={kind === "entry"} onClick={() => setKind("entry")}>{open?.value !== undefined ? "New entry" : "Entry"}</button>
            <button role="tab" data-code aria-selected={kind === "code"} onClick={() => setKind("code")}>Code</button>
            <span className="db-gap" />
            {drafts.size > 0 && kind === "code" && <span className="hint">An entry is not saved</span>}
            <button onClick={() => onBottom(false)}>Close</button>
          </div>
          <div className="db-part" hidden={kind !== "entry"}>
            {open
              ? (
                <Entry
                  key={`${open.key} ${open.value ?? ""}`}
                  id={id}
                  open={open}
                  locked={locked}
                  remote={project.remote}
                  onOpen={(next) => (setOpen(next), draw((n) => n + 1))}
                  onFull={setFull}
                  onDraft={() => draw((n) => n + 1)}
                  onDelete={(key) => setDeleting([key])}
                  onDuplicate={(key) => void create(textOf(keyOf(key).slice(0, -1)), key)}
                />
              )
              : <div className="db-note">The entry that you choose shows here.</div>}
          </div>
          {kind === "code" && <Code id={id} name={`kv:${id}:code`} project={project} nodes={nodes} call={call} added={added} onCall={setCall} />}
        </div>
      )}
      {deleting && <DeleteDialog id={id} keys={deleting} onClose={() => setDeleting(undefined)} onDone={() => { for (const k of deleting) drafts.delete(`${id} ${k}`); if (open && deleting.includes(open.key)) setOpen(undefined); changed(id); }} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

