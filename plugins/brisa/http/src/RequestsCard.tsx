/** The project's requests, as a form over its `.http` files. Nothing is kept outside those files. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPath, listFiles, writeFile } from "@brisa/parts/backend";
import { relativePath } from "@brisa/parts/copyPath";
import { ask, message } from "@brisa/parts/dialog";
import "@brisa/parts/find/find.css";
import { inFolder, useSearchFolder } from "@brisa/parts/find/folder";
import { FolderFilter } from "@brisa/parts/find/FolderFilter";
import { changed } from "@brisa/parts/git/repo";
import { ContextMenu, NameDialog, type MenuAt, type Question } from "@brisa/parts/git/popups";
import { chevron, fileIcon, folderIcon, icons } from "@brisa/parts/icons";
import { K } from "@brisa/parts/keys";
import { baseName, useProject } from "@brisa/parts/project";
import { append, bodyOf, duplicate, remove, setTitle } from "./edit";
import { EnvironmentBar } from "@brisa/parts/http/EnvironmentBar";
import { EnvironmentsDialog } from "./EnvironmentsDialog";
import type { Value } from "./Field";
import { HttpCard } from "./HttpCard";
import { NewFileDialog } from "./NewFileDialog";
import { isHttpFile, parseHttp, type Parsed } from "@brisa/parts/http/parse";
import { RequestForm, type Tab } from "./RequestForm";
import { useRequestFiles } from "./requestFiles";
import { requestRows } from "./requestTree";
import { asCurl, CHOSEN, chosenEnvironment, environments, open as openEntry, refresh, runRequest, update, useHttp } from "@brisa/parts/http/store";
import { environment, environmentNames, fill, REFERENCE } from "@brisa/parts/http/variables";
import "@brisa/parts/http/http.css";
import "./requests.css";

const short = (method: string) => ({ DELETE: "DEL", OPTIONS: "OPT" })[method] ?? method;

type Picked = { path: string; index: number };
/** The width of the list in pixels, and of the response in percent of the rest. */
type Sides = { list: number; answer: number };
type Params = { picked?: Picked; sides?: Sides; asked?: { folder: string } };

export function RequestsCard({ api, params: given }: IDockviewPanelProps<Params>) {
  const { root, openFile, persist } = useProject();
  const { files, write, flush, add, note } = useRequestFiles(root, api);
  const [picked, setPicked] = useState<Picked | undefined>(given.picked);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");
  /** The folder that searches, tasks and the Project card are limited to as well. */
  const [folder, setFolder] = useSearchFolder(root);
  const [tab, setTab] = useState<Tab>("params");
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  const [editingEnv, setEditingEnv] = useState(false);
  /** The folder a new request file is being made in, and the project's files. */
  const [making, setMaking] = useState<{ folder: string; files: string[] }>();
  /** In a narrow card the list takes the form's place while one is picked. */
  const [listing, setListing] = useState(false);
  const [sides, setSides] = useState<Sides>(given.sides ?? { list: 230, answer: 44 });
  const { pending, history } = useHttp(root);
  const card = useRef<HTMLDivElement>(null);

  const relative = (path: string) => relativePath(root, path) ?? path;
  const inside = Object.keys(files ?? {}).filter((path) => inFolder(relative(path), folder));

  useEffect(() => void refresh(root), [root]);
  useEffect(() => {
    if (!files || (picked && files[picked.path] !== undefined)) return;
    const first = inside[0] ?? Object.keys(files)[0];
    setPicked(first ? { path: first, index: 0 } : undefined);
  }, [files]);
  useEffect(() => {
    api.updateParameters({ picked, sides });
    persist();
  }, [picked, sides]);

  const parsed = useMemo(() => Object.fromEntries(Object.entries(files ?? {}).map(([p, t]) => [p, parseHttp(t)])), [files]);
  const text = picked && files?.[picked.path];
  const file = picked && parsed[picked.path];
  const request = picked && file?.requests[Math.min(picked.index, file.requests.length - 1)];

  // Requests typed or deleted above it in the file move it: it is followed by its name.
  const known = useRef<{ picked: Picked; title: string; count: number }>(undefined);
  useEffect(() => {
    if (!picked || !request) return;
    const was = known.current, all = file!.requests;
    if (was && was.picked === picked && was.title && request.title !== was.title && all.length !== was.count) {
      const moved = all.findIndex((r) => r.title === was.title);
      if (moved >= 0) return setPicked({ path: picked.path, index: moved });
    }
    known.current = { picked, title: request.title, count: all.length };
  }, [picked, file]);

  // Variables, for the marks and the tooltips.
  const [env, setEnv] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!picked) return;
    const load = () => environments(root, picked.path).then((all) => setEnv(environment(all, chosenEnvironment(root, environmentNames(all)))), () => {});
    void load();
    window.addEventListener("brisa:fs", load);
    window.addEventListener(CHOSEN, load);
    return () => {
      window.removeEventListener("brisa:fs", load);
      window.removeEventListener(CHOSEN, load);
    };
  }, [root, picked?.path]);
  const value: Value = (name) => {
    if (name.startsWith("$")) return "a new value each time";
    const reference = REFERENCE.exec(name);
    if (reference) return file?.requests.some((r) => r.name === reference[1]) ? `from the response of “${reference[1]}”` : undefined;
    const found = file?.variables[name] ?? env[name];
    if (found === undefined) return;
    const missing = new Set<string>();
    const filled = fill(found, (n) => file?.variables[n] ?? env[n], missing);
    return missing.size ? undefined : filled;
  };

  /** Its own last answer, not the one of the request before. */
  const showLast = (path: string, r: Parsed) => {
    const last = history.find((e) => e.file === path && e.name === r.name && (r.name || (e.request.method === r.method && same(e.request.url, r.url))));
    if (last) void openEntry(root, last.id);
    else update(root, { shown: undefined, error: undefined, tab: "body" });
  };
  const shownOnce = useRef(false);
  useEffect(() => {
    if (shownOnce.current || !request || !picked || !history.length) return;
    shownOnce.current = true;
    showLast(picked.path, request);
  }, [history, request]);

  const pick = (path: string, index: number) => {
    const r = parsed[path].requests[index];
    setPicked({ path, index });
    setListing(false);
    if (tab === "body" ? !bodyOf(files![path], r) : tab === "params" && r.method !== "GET" && bodyOf(files![path], r)) setTab(bodyOf(files![path], r) ? "body" : "params");
    showLast(path, r);
  };

  /** What was just typed here is on the disk before an editor reads it. */
  const show = (path: string, at?: { line: number; column: number }) => void flush().then(() => openFile(path, at));

  const send = () => picked && request && void runRequest(root, picked.path, files![picked.path], request.line);

  const create = (path: string) => {
    const next = append(files![path], "New request");
    write(path, next);
    setPicked({ path, index: parseHttp(next).requests.length - 1 });
    setTab("params");
    setListing(false);
    update(root, { shown: undefined, error: undefined });
  };
  const newFile = (folder: string) =>
    void listFiles(root).then((all) => setMaking({ folder: relativePath(root, folder) ?? "", files: all }), (e) => message(String(e), { title: "HTTP Requests", kind: "error" }));
  const makeFile = async (folder: string, name: string) => {
    const path = await createPath(root, folder ? `${root}/${folder}` : root, name, false);
    // Its folder may have no environment file, so the address has no variable.
    const next = append("", "New request", "http://localhost:8000/");
    await writeFile(path, next);
    add(path, next);
    setPicked({ path, index: 0 });
    setTab("params");
    setListing(false);
    update(root, { shown: undefined, error: undefined });
    changed(root);
  };
  // Asked for from a folder in the Project card.
  useEffect(() => {
    if (!given.asked) return;
    newFile(given.asked.folder);
    api.updateParameters({ asked: undefined });
  }, [given.asked]);

  const menuOf = (e: MouseEvent, path: string, index: number) => {
    e.preventDefault();
    const r = parsed[path].requests[index];
    const now = files![path];
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: "Send Request", hint: K("⌘⏎"), run: () => (pick(path, index), void runRequest(root, path, now, r.line)) },
      { label: "Open in File", run: () => show(path, { line: r.line, column: 0 }) },
      { label: "Copy as cURL", run: () => void asCurl(root, path, now, r.line).then((c) => navigator.clipboard.writeText(c), (x) => update(root, { error: String(x.message ?? x), shown: undefined, tab: "body" })) },
      "separator",
      { label: "Rename…", run: () => rename(path, r) },
      { label: "Duplicate", run: () => (write(path, duplicate(now, r)), setPicked({ path, index: index + 1 })) },
      { label: "Delete…", run: async () => {
        if (!await ask(`Delete “${nameOf(r)}” from ${relativePath(root, path)}?`, { title: "HTTP Requests", kind: "warning" })) return;
        write(path, remove(now, r));
        if (picked?.path === path && index <= picked.index) setPicked({ path, index: Math.max(0, picked.index - 1) });
      } },
    ] });
  };
  const rename = (path: string, r: Parsed) =>
    setQuestion({ title: "Rename request", initial: nameOf(r), placeholder: "Name", spaces: true, ok: "Rename", run: (title) => write(path, setTitle(files![path], r, title)) });

  if (!files) return <div className="fill http" />;
  const wanted = filter.trim().toLowerCase();
  const matching = (path: string) => parsed[path].requests.map((r, index) => ({ r, index })).filter(({ r }) => `${nameOf(r)} ${r.method} ${r.url}`.toLowerCase().includes(wanted));
  // In a filtered folder the tree starts with what is in it: the button above names the folder.
  const base = folder ? `${root}/${folder}` : root;
  const rows = requestRows(inside.filter((path) => !wanted || matching(path).length), base, wanted ? [] : closed);
  const toggle = (path: string) => setClosed((now) => { const next = new Set(now); if (!next.delete(path)) next.add(path); return next; });
  /** Where a new request goes: the picked file, unless the filter hides it. */
  const target = picked && inside.includes(picked.path) ? picked.path : inside[0];
  const list = (
    <div className="req-list">
      <div className="req-env">{picked && <EnvironmentBar root={root} path={picked.path} />}
        {picked && <button title="Edit Environments" onClick={() => setEditingEnv(true)}>{icons.settings}</button>}
      </div>
      <div className="req-find">
        <input value={filter} placeholder="Filter requests" spellCheck={false} onChange={(e) => setFilter(e.target.value)} />
        <button title="New request or file" onClick={(e) => {
          const at = e.currentTarget.getBoundingClientRect();
          setMenu({ x: at.left, y: at.bottom + 4, items: [
            { label: "New Request", hint: target && relative(target), disabled: !target, run: () => create(target) },
            { label: "New Request File…", run: () => newFile(target ? folderOf(target) : base) },
          ] });
        }}>{icons.plus}</button>
      </div>
      <FolderFilter folder={folder} files={Object.keys(files).map(relative)} onChange={setFolder} />
      <div className="tree">
        {rows.map((row) => {
          if (row.type === "folder") {
            const path = `${base}/${row.path}`;
            return (
              <div key={path} className="row" style={pad(row.depth)} title={path} onClick={() => toggle(path)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: [
                  { label: "New Request File Here…", run: () => newFile(path) },
                  "separator",
                  { label: "Filter from Here", run: () => setFolder(relative(path)) },
                  ...folder ? [{ label: "Clear Folder Filter", run: () => setFolder("") }] : [],
                ] }); }}>
                <span className="chevron">{chevron(!!wanted || !closed.has(path))}</span>
                {folderIcon(false)}
                <span>{row.name}</span>
              </div>
            );
          }
          const path = row.change.full;
          const open = !!wanted || !closed.has(path);
          return (
            <section key={path}>
              <div className="row" style={pad(row.depth)} title={path} onClick={() => toggle(path)} onDoubleClick={() => show(path)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: [{ label: "New Request", run: () => create(path) }, { label: "New Request File Here…", run: () => newFile(folderOf(path)) }, { label: "Open File", run: () => show(path) }] }); }}>
                <span className="chevron">{chevron(open)}</span>
                {fileIcon(path)}
                <span>{baseName(path)}</span>
              </div>
              {open && matching(path).map(({ r, index }) => (
                <div key={index} className={picked?.path === path && picked.index === index ? "row selected" : "row"} style={pad(row.depth, 20)}
                  title={`${r.method} ${r.url}`} onClick={() => pick(path, index)} onDoubleClick={() => show(path, { line: r.line, column: 0 })} onContextMenu={(e) => menuOf(e, path, index)}>
                  <span className={`req-method ${r.method}`}>{short(r.method)}</span>
                  <span>{nameOf(r)}</span>
                </div>
              ))}
            </section>
          );
        })}
        {!inside.length && <div className="req-note">{folder ? `No .http files in ${folder}` : "No .http files in this project yet."}</div>}
        {!!inside.length && !rows.length && <div className="req-note">No request matches</div>}
      </div>
    </div>
  );

  const drag = (which: "list" | "answer") => (e: ReactPointerEvent) => {
    const box = card.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (at: PointerEvent) =>
      setSides((now) => which === "list"
        ? { ...now, list: Math.min(420, Math.max(160, at.clientX - box.left)) }
        : { ...now, answer: Math.min(70, Math.max(25, ((box.right - at.clientX) / (box.width - now.list)) * 100)) });
    const target = e.currentTarget as HTMLElement;
    target.addEventListener("pointermove", move);
    target.addEventListener("lostpointercapture", () => target.removeEventListener("pointermove", move), { once: true });
  };

  return (
    <div className="requests" ref={card}>
      <div className={listing ? "req-parts listing" : "req-parts"} style={{ "--list": `${sides.list}px`, "--answer": `${sides.answer}%` } as CSSProperties}
        onKeyDownCapture={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); send(); } }}>
        {list}
        <i className="req-split" onPointerDown={drag("list")} />
        <div className="req-main">
          {request && picked && text !== undefined
            ? (
              <RequestForm note={note} key={`${picked.path} ${picked.index}`} text={text} request={request} tab={tab} setTab={setTab} value={value} busy={!!pending} send={send} editEnvironments={() => setEditingEnv(true)}
                write={(next) => write(picked.path, next)}
                title={
                  <div className="req-title">
                    <button className="req-back" onClick={() => setListing(!listing)}>{icons.log} All requests</button>
                    <b title="Double-click to rename" onDoubleClick={() => rename(picked.path, request)}>{nameOf(request)}</b>
                    <button className="req-place" title="Open in File" onClick={() => show(picked.path, { line: request.line, column: 0 })}>
                      {relativePath(root, picked.path)}:{request.line}
                    </button>
                  </div>
                } />
            )
            : <div className="center">Pick a request</div>}
          <i className="req-split" onPointerDown={drag("answer")} />
          <div className="req-answer"><HttpCard empty="No response yet" /></div>
        </div>
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {editingEnv && picked && <EnvironmentsDialog root={root} path={picked.path} openFile={show} onClose={() => setEditingEnv(false)} />}
      {making && <NewFileDialog {...making} project={baseName(root)} create={makeFile} onClose={() => setMaking(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

/** The indent of a row in the tree. */
const pad = (depth: number, more = 0) => ({ paddingLeft: `calc(${6 + depth * 14 + more}px * var(--ui-scale))` });
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const nameOf = (r: Parsed) => r.title || r.name || r.url.replace(/^\{\{.*?\}\}/, "");
/** Whether a sent address can be this one: its path without variables. */
const same = (sent: string, written: string) => sent.split("?")[0].endsWith(written.split("?")[0].replace(/^.*\}\}/, ""));

