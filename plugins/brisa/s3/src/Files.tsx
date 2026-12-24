/** The files of a bucket, a folder at a time: a list or pictures, with drag and drop from this computer, between folders and to other buckets. */
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as pickFiles } from "@tauri-apps/plugin-dialog";
import type { DockviewPanelApi } from "dockview-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ask as confirm } from "@brisa/parts/dialog";
import { ContextMenu, NameDialog, type MenuAt, type Question } from "@brisa/parts/git/popups";
import { fileIcon, folderIcon, icons } from "@brisa/parts/icons";
import { setting } from "@brisa/parts/settings/store";
import { copy, download, head, list, makeFolder, measure, plan, preview, removeKeys, rename, restore, search, send, type Connection, type Entry, type Listing, type Place, type Sent } from "./api";
import { Conflicts } from "./Conflicts";
import { Details } from "./Details";
import { isImage, isText, many, nameOf, parentOf, size, when } from "./format";
import { KINDS, isLocal, urlOf } from "./kinds";
import { Share } from "./Share";
import { TextFile } from "./TextFile";
import { transfer } from "./transfers";
import { changed, fail, lockOf, useS3, useSide } from "./use";

type Props = { card: DockviewPanelApi; c: Connection; /** Why its keys may change nothing. */ cannot: string; all: Connection[]; start: Place; details: boolean; grid: boolean; narrow: boolean; shown: boolean; onGrid: (grid: boolean) => void };
type Row = { key: string; folder: boolean; entry?: Entry };
type Sort = { by: "name" | "size" | "modified"; down: boolean };
/** How far the pointer goes before a press is a drag. */
const FAR = 5;

export function Files({ card, c, cannot, all, start, details, grid, narrow, shown, onGrid }: Props) {
  const { id, bucket } = start;
  const [prefix, setPrefix] = useState(start.prefix);
  const [gone, setGone] = useState(false);
  const [parts, setParts] = useState<Listing>();
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState("");
  const [everywhere, setEverywhere] = useState<{ text: string; files: Entry[]; looked: number }>();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState("");
  const [sort, setSort] = useState<Sort>({ by: "name", down: false });
  const [editing, setEditing] = useState<string>();
  const [sharing, setSharing] = useState<{ key: string; upload: boolean }>();
  const [asking, setAsking] = useState<{ at: Place; files: Sent[]; label: string }>();
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  const [drag, setDrag] = useState<{ names: string[]; x: number; y: number; over?: Place; copy: boolean }>();
  const [outside, setOutside] = useState<Place>();
  const table = useRef<HTMLDivElement>(null), dirty = useRef(false);
  const lock = (lockOf(c) || cannot), here: Place = { id, bucket, prefix };
  const { value, error, kind } = useS3(id, () => list(here, gone), [bucket, prefix, gone]);

  // A look every few seconds, where it costs nothing.
  const every = c.refresh ?? (isLocal(c.endpoint) ? setting("s3.refresh") : 0);
  useEffect(() => {
    if (!every || !shown || !value) return;
    const timer = setInterval(() => !document.hidden && card.isVisible && changed(id), every * 1000);
    return () => clearInterval(timer);
  }, [every, shown, id, !value]);
  useEffect(() => setParts(undefined), [value]);
  const found = parts ?? value;
  const loadMore = async () => {
    if (!found?.next || more) return;
    setMore(true);
    const next = await list(here, gone, found.next).catch(fail);
    if (next) setParts({ folders: [...found.folders, ...next.folders], files: [...found.files, ...next.files], next: next.next });
    setMore(false);
  };

  const go = (to: string) => {
    if (editing && dirty.current) return fail({ kind: "message", message: "Save or discard the changes of the file first." });
    setEditing(undefined);
    setPrefix(to);
    setChosen(new Set());
    setFilter("");
    setEverywhere(undefined);
  };
  const rows = useMemo(() => {
    const wanted = filter.trim().toLowerCase();
    const way = sort.down ? -1 : 1;
    const by = (a: Entry, b: Entry) => way * (sort.by === "size" ? a.size - b.size : sort.by === "modified" ? a.modified - b.modified : a.key.localeCompare(b.key, "en", { numeric: true }));
    const files = (everywhere?.files ?? found?.files ?? []).filter((f) => everywhere || nameOf(f.key).toLowerCase().includes(wanted));
    const folders = everywhere ? [] : (found?.folders ?? []).filter((f) => nameOf(f).toLowerCase().includes(wanted));
    if (sort.by === "name" && sort.down) folders.reverse();
    return [...folders.map((key): Row => ({ key, folder: true })), ...[...files].sort(by).map((entry): Row => ({ key: entry.key, folder: false, entry }))];
  }, [found, filter, sort, everywhere]);
  const picked = rows.filter((r) => chosen.has(r.key)), keys = picked.map((r) => r.key), one = picked.length === 1 ? picked[0] : undefined;

  const choose = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }, key: string) => {
    if (e.shiftKey && last) {
      const a = rows.findIndex((r) => r.key === last), b = rows.findIndex((r) => r.key === key);
      return setChosen(new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.key)));
    }
    setLast(key);
    if (!e.metaKey && !e.ctrlKey) return setChosen(new Set([key]));
    setChosen((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next; });
  };
  const act = (work: Promise<unknown>, then?: () => void) => void work.then(() => (then?.(), changed(id)), fail);
  const search_ = () => {
    const text = filter.trim();
    if (text) void search(here, text).then((r) => (setChosen(new Set()), setEverywhere({ text, ...r })), fail);
  };

  const upload = async (at: Place, paths: string[]) => {
    if (lock) return fail({ kind: "message", message: lock });
    const files = await plan(at, paths).catch(fail);
    if (!files?.length) return;
    const label = `Upload ${files.length === 1 ? nameOf(files[0].key) : many(files.length, "file")} to ${at.bucket}`;
    if (files.some((f) => f.exists)) setAsking({ at, files, label });
    else begin(at, files, label);
  };
  const begin = (at: Place, files: Sent[], label: string) => {
    if (files.length) transfer(label, at, files.length, files.reduce((n, f) => n + f.size, 0), (job) => send(job, at.id, at.bucket, files, setting("s3.uploads")));
  };
  const ask = async (directory: boolean) => {
    const got = await pickFiles({ multiple: true, directory, title: directory ? "Upload a folder" : "Upload files" });
    if (got) await upload(here, [got].flat());
  };
  const get = async (names: string[]) => {
    const folder = await pickFiles({ directory: true, title: "Download to" });
    if (!folder) return;
    const total = await measure(id, bucket, names).catch(fail);
    if (total) transfer(`Download ${names.length === 1 ? nameOf(names[0]).replace(/\/$/, "") : many(total.files, "file")}`, here, total.files, total.size, (job) => download(job, id, bucket, names, String(folder)));
  };
  const drop = async (names: string[]) => {
    if (!names.length || lock) return;
    const total = await measure(id, bucket, names).catch(fail);
    if (!total) return;
    const versioned = c.kind !== "r2" && await head(id, bucket, names.find((n) => !n.endsWith("/")) ?? "").then((h) => !!h.versions, () => false);
    if (!versioned || setting("s3.confirmDelete") || names.some((n) => n.endsWith("/"))) {
      const what = names.length === 1 ? nameOf(names[0]).replace(/\/$/, "") : many(names.length, "item");
      const inside = names.some((n) => n.endsWith("/")) ? ` ${many(total.files, "file")} in all, ${size(total.size)}.` : "";
      if (!await confirm(`Delete ${what} from ${bucket}?${inside} ${versioned ? "Old versions are kept, so Show Deleted can bring it back." : "The bucket keeps no old versions, so this cannot be undone."}`, { title: c.stage === "production" ? "Delete from production" : "Delete", kind: "warning", okLabel: "Delete" })) return;
    }
    act(removeKeys(id, bucket, names), () => setChosen(new Set()));
  };
  const again = (key: string) => setQuestion({ title: `Rename ${nameOf(key).replace(/\/$/, "")}`, initial: nameOf(key).replace(/\/$/, ""), spaces: true, ok: "Rename", run: (name) => {
    const to = parentOf(key) + name.trim().replace(/^\/+|\/+$/g, "") + (key.endsWith("/") ? "/" : "");
    if (to !== key) act(rename(id, bucket, key, to), () => setChosen(new Set([to])));
  } });
  const folder = () => setQuestion({ title: "New folder", placeholder: "Name", spaces: true, ok: "Create", run: (name) => {
    const made = `${prefix}${name.trim().replace(/^\/+|\/+$/g, "")}/`;
    act(makeFolder({ ...here, prefix: made }), () => setChosen(new Set([made])));
  } });
  const move = async (names: string[], to: Place, copies: boolean) => {
    const target = all.find((o) => o.id === to.id);
    if (!target) return;
    const same = to.id === id && to.bucket === bucket, moves = same && !copies;
    if (moves && names.every((n) => parentOf(n) === to.prefix)) return;
    if (same && names.some((n) => n.endsWith("/") && to.prefix.startsWith(n))) return fail({ kind: "message", message: "A folder cannot go inside itself." });
    if (lockOf(target)) return fail({ kind: "message", message: lockOf(target) });
    if (target.stage === "production" && !same && !await confirm(`Copy ${names.length === 1 ? nameOf(names[0]) : many(names.length, "item")} to ${to.bucket}, which is production?`, { title: "S3 Buckets", kind: "warning", okLabel: "Copy" })) return;
    await copy(here, names, to, moves).then(() => { setChosen(new Set()); changed(id); if (to.id !== id) changed(to.id); }, fail);
  };
  const openRow = (r: Row) => r.folder ? go(r.key) : !r.entry?.gone && isText(r.key) && setEditing(r.key);
  const onRowMenu = (e: MouseEvent, r: Row) => {
    e.preventDefault();
    e.stopPropagation();
    const mine = chosen.has(r.key) ? keys : [r.key], single = mine.length === 1;
    if (!chosen.has(r.key)) choose({ shiftKey: false, metaKey: false, ctrlKey: false }, r.key);
    const items: MenuAt["items"] = r.entry?.gone
      ? [{ label: "Restore", disabled: !!lock, run: () => act(restore(id, bucket, r.key)) }]
      : [
        ...(single && r.folder ? [{ label: "Open", run: () => go(r.key) }] : []),
        ...(single && !r.folder && isText(r.key) ? [{ label: lock ? "View" : "Edit", hint: "Enter", run: () => setEditing(r.key) }] : []),
        ...(everywhere && single ? [{ label: "Show in Its Folder", run: () => (go(parentOf(r.key)), setChosen(new Set([r.key]))) }] : []),
        { label: "Download…", run: () => void get(mine) },
        ...(single && !r.folder ? [{ label: "Share Link…", run: () => setSharing({ key: r.key, upload: false }) }] : []),
        ...(single && r.folder ? [{ label: "Link to Upload Here…", disabled: !!lock, run: () => setSharing({ key: r.key, upload: true }) }] : []),
        "separator" as const,
        ...(single ? [{ label: "Copy Key", run: () => void navigator.clipboard.writeText(r.key) }] : []),
        ...(single && !r.folder ? [{ label: "Copy Address", run: () => void navigator.clipboard.writeText(urlOf(c, bucket, r.key)) }] : []),
        ...(single ? [{ label: "Copy S3 URI", run: () => void navigator.clipboard.writeText(`s3://${bucket}/${r.key}`) }] : []),
        "separator" as const,
        ...(single ? [{ label: "Rename…", hint: "F2", disabled: !!lock, run: () => again(r.key) }] : []),
        { label: "Delete…", hint: "Del", disabled: !!lock, run: () => void drop(mine) },
      ];
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.target !== table.current) return;
    const at = rows.findIndex((r) => r.key === last);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && rows.length) {
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))];
      setLast(next.key);
      setChosen((now) => new Set(e.shiftKey ? [...now, next.key] : [next.key]));
      table.current!.querySelector(`[data-key="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && one) openRow(one);
    else if (e.key === "Backspace" && !e.metaKey && prefix) go(parentOf(prefix));
    else if ((e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) && keys.length) void drop(keys);
    else if (e.key === "F2" && one && !lock) again(one.key);
    else if (e.key === "Escape") setChosen(new Set());
    else if (e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey)) setChosen(new Set(rows.map((r) => r.key)));
    else return;
    e.preventDefault();
  };

  const placeAt = (x: number, y: number): Place | undefined => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-into]");
    return el && table.current?.closest(".s3")?.contains(el) ? JSON.parse(el.dataset.into!) : undefined;
  };
  const press = (e: PointerEvent, r: Row) => {
    if (e.button || r.entry?.gone) return;
    const names = chosen.has(r.key) ? keys : [r.key], from = { x: e.clientX, y: e.clientY };
    let live = false, over: Place | undefined, copies = false;
    const go = (e: globalThis.PointerEvent) => {
      if (!live && Math.hypot(e.clientX - from.x, e.clientY - from.y) < FAR) return;
      if (!live) live = true, setChosen(new Set(names));
      over = placeAt(e.clientX, e.clientY);
      copies = e.altKey || !!over && (over.id !== id || over.bucket !== bucket);
      setDrag({ names, x: e.clientX, y: e.clientY, over, copy: copies });
    };
    const end = (drop: boolean) => {
      removeEventListener("pointermove", go);
      removeEventListener("pointerup", up);
      removeEventListener("keydown", key, true);
      setDrag(undefined);
      if (!live) return;
      // The click that ends a drag chooses nothing.
      const mute = (e: Event) => e.stopPropagation();
      addEventListener("click", mute, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", mute, true));
      if (drop && over) void move(names, over, copies);
    };
    const up = () => end(true), key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && live && (e.stopPropagation(), end(false));
    addEventListener("pointermove", go);
    addEventListener("pointerup", up);
    addEventListener("keydown", key, true);
  };
  // Files dropped from the file manager go where the pointer is.
  const send_ = useRef(upload);
  send_.current = upload;
  useEffect(() => {
    let off = () => {}, gone = false;
    void getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      if (p.type === "leave") return setOutside(undefined);
      const dpr = window.devicePixelRatio || 1, at = placeAt(p.position.x / dpr, p.position.y / dpr);
      setOutside(p.type === "drop" ? undefined : at);
      if (p.type === "drop" && at) void send_.current(at, p.paths);
    }).then((fn) => (gone ? fn() : (off = fn))).catch(() => {});
    return () => { gone = true; off(); };
  }, []);

  const over = drag?.over ?? outside, isOver = (to: string) => !!over && over.id === id && over.bucket === bucket && over.prefix === to;
  useEffect(() => {
    const text = over && JSON.stringify(over);
    const all = document.querySelectorAll<HTMLElement>(".s3 .tree [data-into]");
    all.forEach((el) => el.classList.toggle("drop-into", el.dataset.into === text));
    return () => all.forEach((el) => el.classList.remove("drop-into"));
  }, [over && JSON.stringify(over)]);
  const into = (to: string) => ({ "data-into": JSON.stringify({ id, bucket, prefix: to }) });
  const steps = prefix.split("/").filter(Boolean);
  const total = (found?.files ?? []).reduce((n, f) => n + f.size, 0);
  const side = details && !narrow && !editing, { style, splitter } = useSide();
  const th = (by: Sort["by"], label: string, className?: string) => (
    <th className={className} aria-sort={sort.by === by ? (sort.down ? "descending" : "ascending") : undefined}><button onClick={() => setSort({ by, down: sort.by === by ? !sort.down : by !== "name" })}>{label}</button></th>
  );
  return (
    <div className="s3-files">
      <div className="db-bar s3-bar">
        <nav className="s3-path" aria-label="Folder">
          <button {...into("")} className={isOver("") ? "over" : undefined} onClick={() => go("")}>{icons.bucket}{bucket}</button>
          {steps.map((s, i) => { const to = `${steps.slice(0, i + 1).join("/")}/`; return <span key={to}><i>/</i><button {...into(to)} className={isOver(to) && to !== prefix ? "over" : undefined} onClick={() => go(to)}>{s}</button></span>; })}
          {editing && <span><i>/</i><b>{nameOf(editing)}</b></span>}
        </nav>
        {!editing && (
          <>
            <button className="kd-small kp-panel" aria-pressed={!grid} title="As a list" aria-label="As a list" onClick={() => onGrid(false)}>{icons.list}</button>
            <button className="kd-small kp-panel" aria-pressed={grid} title="As pictures" aria-label="As pictures" onClick={() => onGrid(true)}>{icons.grid}</button>
            <button disabled={!!lock} title={lock || undefined} onClick={folder}>New Folder</button>
            <button className="main" disabled={!!lock} title={lock || "Or drop files here"} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items: [{ label: "Files…", run: () => void ask(false) }, { label: "Folder…", run: () => void ask(true) }, "separator", { label: "Link to Upload Here…", run: () => setSharing({ key: prefix, upload: true }) }] }); }}>Upload</button>
          </>
        )}
      </div>
      {editing ? <TextFile c={c} bucket={bucket} name={editing} onDirty={(d) => (dirty.current = d)} onClose={() => setEditing(undefined)} /> : (
        <>
          <div className="db-bar s3-find">
            <input className="db-find" value={filter} placeholder="Filter this folder, or press Enter to search below it" aria-label="Filter" onChange={(e) => { setFilter(e.target.value); if (everywhere) setEverywhere(undefined); }} onKeyDown={(e) => e.key === "Enter" ? search_() : e.key === "Escape" && (setFilter(""), setEverywhere(undefined))} />
            {KINDS[c.kind].versions && <label className="db-live"><input type="checkbox" checked={gone} onChange={(e) => setGone(e.target.checked)} />Show deleted</label>}
          </div>
          {everywhere && <div className="krv-pending kp-copy"><span>{many(everywhere.files.length, "file")} with “{everywhere.text}” in the name, of {everywhere.looked.toLocaleString("en-US")} in {prefix || bucket}</span><button className="db-button" onClick={() => (setEverywhere(undefined), setFilter(""))}>Close Search</button></div>}
          <div className="s3-split" style={style}>
            <div className={`s3-view${isOver(prefix) && !everywhere ? " over" : ""}`} ref={table} tabIndex={0} {...into(prefix)} aria-label="Files" onKeyDown={onKey}
              onClick={(e) => e.target === e.currentTarget && setChosen(new Set())}
              onContextMenu={(e) => { if (e.defaultPrevented) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: [{ label: "Upload Files…", disabled: !!lock, run: () => void ask(false) }, { label: "Upload Folder…", disabled: !!lock, run: () => void ask(true) }, { label: "New Folder…", disabled: !!lock, run: folder }, "separator", { label: "Refresh", run: () => changed(id) }] }); }}
              onScroll={(e) => { const t = e.currentTarget; if (t.scrollTop + t.clientHeight > t.scrollHeight - 200) void loadMore(); }}>
              {error && <div className="db-error">{kind === "secrets" ? "Sign in first, in the list." : error}</div>}
              {!found && !error && <div className="db-note">Reading…</div>}
              {found && !rows.length && (filter
                ? <div className="db-note">No name here has “{filter}”. Press Enter to search the folders below too.</div>
                : <div className="s3-empty">{icons.bucket}<b>{prefix ? "This folder is empty" : "This bucket is empty"}</b><span className="hint">{lock || "Drop files or folders here, or use Upload."}</span></div>)}
              {rows.length > 0 && !grid && (
                <table>
                  <thead><tr>{th("name", "Name")}{th("size", "Size", "num")}{th("modified", "Changed")}</tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key} data-key={r.key} aria-selected={chosen.has(r.key)} className={[r.entry?.gone && "gone", r.folder && isOver(r.key) && "over"].filter(Boolean).join(" ") || undefined} {...(r.folder && into(r.key))}
                        onPointerDown={(e) => press(e, r)} onClick={(e) => { table.current?.focus(); choose(e, r.key); }} onDoubleClick={() => openRow(r)} onContextMenu={(e) => onRowMenu(e, r)}>
                        <td><span className="s3-name">{r.folder ? folderIcon(false) : fileIcon(r.key)}{r.folder ? <button onClick={(e) => { if (e.shiftKey || e.metaKey || e.ctrlKey) return; e.stopPropagation(); go(r.key); }}>{nameOf(r.key).slice(0, -1)}</button> : <span>{everywhere ? r.key.slice(prefix.length) : nameOf(r.key)}</span>}{r.entry?.gone && <span className="hint">deleted</span>}{r.entry && r.entry.storage !== "STANDARD" && <span className="s3-class" title="Its storage class">{r.entry.storage.toLowerCase().replaceAll("_", " ")}</span>}</span></td>
                        <td className="num">{r.entry && !r.entry.gone ? size(r.entry.size) : ""}</td>
                        <td>{r.entry ? when(r.entry.modified) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {rows.length > 0 && grid && (
                <div className="s3-grid">
                  {rows.map((r) => (
                    <div key={r.key} data-key={r.key} className={`s3-tile${r.entry?.gone ? " gone" : ""}${r.folder && isOver(r.key) ? " over" : ""}`} aria-selected={chosen.has(r.key)} {...(r.folder && into(r.key))} title={nameOf(r.key)}
                      onPointerDown={(e) => press(e, r)} onClick={(e) => { table.current?.focus(); choose(e, r.key); }} onDoubleClick={() => openRow(r)} onContextMenu={(e) => onRowMenu(e, r)}>
                      <div className="s3-thumb">{r.folder ? folderIcon(false) : isImage(r.key) && !r.entry?.gone && r.entry!.size <= setting("s3.previewSize") * 1e6 ? <Thumb id={id} bucket={bucket} entry={r.entry!} /> : fileIcon(r.key)}</div>
                      <span>{nameOf(r.key).replace(/\/$/, "")}</span>
                      <span className="hint">{r.entry ? size(r.entry.size) : "Folder"}</span>
                    </div>
                  ))}
                </div>
              )}
              {found?.next && !everywhere && !filter && <div className="db-note">{more ? "Reading more…" : <button className="krv-link kd-inline" onClick={() => void loadMore()}>Read more</button>}</div>}
            </div>
            {side && splitter}
            {side && <Details c={c} bucket={bucket} prefix={prefix} picked={picked} onEdit={setEditing} onShare={(key) => setSharing({ key, upload: false })} onDownload={(k) => void get(k)} onDelete={(k) => void drop(k)} onRestore={(key, v) => act(restore(id, bucket, key, v))} />}
          </div>
          <div className="db-bar s3-foot">
            {picked.length > 0 && !(side && picked.length === 1)
              ? <><span className="hint">{picked.length === 1 ? nameOf(keys[0]) : `${picked.length} selected`}</span><span className="db-gap" /><button onClick={() => void get(keys)}>Download…</button>{one && !one.folder && <button onClick={() => setSharing({ key: one.key, upload: false })}>Share Link…</button>}<button disabled={!!lock} onClick={() => void drop(keys)}>Delete…</button></>
              : <><span className="hint">{found ? [found.folders.length && many(found.folders.length, "folder"), many(found.files.length, "file") + (found.next ? " so far" : ""), size(total)].filter(Boolean).join(", ") : ""}</span><span className="db-gap" />{every > 0 && <span className="hint">Refreshes every {every} s</span>}</>}
          </div>
        </>
      )}
      {drag && createPortal(<div className="s3-drag" style={{ left: drag.x + 12, top: drag.y + 10 }}>{drag.names.length === 1 ? nameOf(drag.names[0]).replace(/\/$/, "") : many(drag.names.length, "item")}<span className="hint">{drag.over ? `${drag.copy ? "Copy" : "Move"} to ${drag.over.prefix || drag.over.bucket}` : "Drop it on a folder or a bucket"}</span></div>, document.body)}
      {asking && <Conflicts files={asking.files} bucket={asking.at.bucket} versions={KINDS[c.kind].versions} onClose={() => setAsking(undefined)} onDone={(files) => { setAsking(undefined); begin(asking.at, files, `Upload ${files.length === 1 ? nameOf(files[0].key) : many(files.length, "file")} to ${asking.at.bucket}`); }} />}
      {sharing && <Share c={c} bucket={bucket} name={sharing.key} upload={sharing.upload} onClose={() => setSharing(undefined)} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

function Thumb({ id, bucket, entry }: { id: string; bucket: string; entry: Entry }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let gone = false;
    void preview(id, bucket, entry.key).then((p) => !gone && p.kind === "image" && setUrl(p.url), () => {});
    return () => void (gone = true);
  }, [entry.key, entry.modified]);
  return url ? <img src={url} alt="" draggable={false} /> : fileIcon(entry.key);
}
