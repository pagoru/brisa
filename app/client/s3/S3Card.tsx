/** Files in object storage: the connections with their buckets at the left, and the bucket that shows. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ask as confirm } from "../dialog";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "../git/popups";
import { chevron, icons } from "../icons";
import { showSettings, useProject } from "../project";
import { buckets as readBuckets, connections as readConnections, findAll, remove, removeBucket, signIn, type Connection, type Place } from "./api";
import { BucketPage, type Tab } from "./BucketPage";
import { NewBucket } from "./NewBucket";
import { empty, hostOf, STAGES } from "./kinds";
import { ServerPage, type ServerTab } from "./Server";
import { Setup } from "./Setup";
import { changed, fail, usePanels, useS3 } from "./use";
import "../database/database.css";
import "../database/krv/krv.css";
import "../database/krv/diagram.css";
import "./s3.css";

/** Less room than this shows the list or a bucket, not both. */
const NARROW = 640;

export function S3Card({ api }: IDockviewPanelProps) {
  const { root } = useProject();
  const [all, setAll] = useState<Connection[]>();
  const [found, setFound] = useState<Connection[]>([]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<Place & { /** Without a bucket it is the server itself. */ tab?: Tab | ServerTab; turn: number }>();
  const [setup, setSetup] = useState<Connection>();
  const [making, setMaking] = useState<Connection>();
  const [filter, setFilter] = useState("");
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  const [panels, setPanels] = usePanels();
  const place = useRef<HTMLDivElement>(null);

  const read = async () => {
    const [saved, seen] = await Promise.all([readConnections(root), findAll(root)]);
    setAll(saved);
    setFound(seen);
    return saved;
  };
  useEffect(() => {
    void read().then(async (saved) => {
      // The first look needs no click: the project's own storage shows.
      const own = saved.filter((c) => c.where !== "all"), first = own.find((c) => c.stage === "local") ?? own[0];
      if (!first) return;
      setOpen(new Set([first.id]));
      const [bucket] = await readBuckets(first.id).catch(() => []);
      if (bucket) setAt((now) => now ?? { id: first.id, bucket: bucket.name, prefix: "", turn: 0 });
    }, fail);
  }, [root]);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => e.contentRect.width && setNarrow(e.contentRect.width < NARROW));
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, []);

  const show = (id: string, bucket: string, tab?: Tab | ServerTab, prefix = "") => (setSetup(undefined), setAt({ id, bucket, prefix, tab, turn: Date.now() }));
  const toggle = (id: string) => setOpen((now) => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const onMenu = (e: MouseEvent, items: MenuItem[]) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, items }));
  const add = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const writes = (all ?? []).filter((c) => !c.readOnly);
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      { label: "Connection…", run: () => setSetup(empty()) },
      ...found.map((c) => ({ label: c.name, hint: c.found, run: () => setSetup(c) })),
      ...(writes.length ? ["separator" as const, ...writes.map((c) => ({ label: "New Bucket…", hint: c.name, run: () => setMaking(c) }))] : []),
      "separator",
      { label: "Settings", run: () => showSettings("s3") },
    ] });
  };
  const forget = async (c: Connection) => {
    if (!await confirm(`Remove ${c.name} from ${c.where === "all" ? "every project" : "this project"}${c.signIn === "typed" ? ", with its saved keys" : ""}? Its buckets and files are not touched.`, { title: "S3 Buckets", kind: "warning", okLabel: "Remove" })) return;
    await remove(root, c.id).catch(fail);
    if (at?.id === c.id) setAt(undefined);
    await read();
  };
  const connectionMenu = (c: Connection): MenuItem[] => [
    ...(c.server ? [{ label: "Manage the Server", run: () => show(c.id, "") }, { label: "Users", run: () => show(c.id, "", "users") }, { label: "Access Keys", run: () => show(c.id, "", "keys") }, "separator" as const] : []),
    { label: "New Bucket…", disabled: c.readOnly, run: () => setMaking(c) },
    { label: "Refresh", run: () => changed(c.id) },
    "separator",
    { label: "Settings…", run: () => setSetup(c) },
    { label: "Remove from the List…", run: () => void forget(c) },
  ];
  const drop = (c: Connection, bucket: string) => setQuestion({
    title: `Type ${bucket} to delete the bucket`, placeholder: bucket, ok: "Delete",
    run: (typed) => typed === bucket ? void removeBucket(c.id, bucket).then(() => { if (at?.id === c.id && at.bucket === bucket) setAt(undefined); changed(c.id); }, fail) : fail({ kind: "message", message: "That is another name. Nothing was deleted." }),
  });
  const bucketMenu = (c: Connection, bucket: string): MenuItem[] => [
    { label: "Open", run: () => show(c.id, bucket) },
    { label: "Sync a Folder…", run: () => show(c.id, bucket, "sync") },
    { label: "Bucket Settings", run: () => show(c.id, bucket, "bucket") },
    { label: "Copy Name", run: () => void navigator.clipboard.writeText(bucket) },
    "separator",
    { label: "Delete Bucket…", disabled: c.readOnly, run: () => drop(c, bucket) },
  ];

  const now = all?.find((c) => c.id === at?.id);
  const beside = !!setup || (!!at && !!now);
  const sorted = [...all ?? []].sort((a, b) => Number(a.where === "all") - Number(b.where === "all")), groups = sorted.at(-1)?.where === "all";
  const wanted = filter.trim().toLowerCase();
  const list = (
    <>
      <div className="db-bar">
        <button onClick={add}>Add…</button>
        {!!all?.length && <input className="db-find" value={filter} placeholder="Filter" aria-label="Filter buckets" onChange={(e) => setFilter(e.target.value)} />}
      </div>
      <div className="tree">
        {sorted.map((c, i) => (
          <section key={c.id}>
            {groups && (!i || c.where === "all" && sorted[i - 1].where !== "all") && <div className="s3-group hint">{c.where === "all" ? "Every project" : "This project"}</div>}
            <Row depth={0} open={open.has(c.id)} title={c.kind === "aws" ? undefined : c.endpoint} onClick={() => toggle(c.id)} onMenu={(e) => onMenu(e, connectionMenu(c))} onSettings={() => setSetup(c)}>
              {icons.shared}
              <b>{c.name}</b>
              <StageMark c={c} inList />
              <span className="hint">{hostOf(c)}</span>
            </Row>
            {open.has(c.id) && c.server && !wanted && <Row depth={1} on={!setup && at?.id === c.id && !at.bucket} onClick={() => show(c.id, "")} onMenu={(e) => onMenu(e, connectionMenu(c))}>{icons.server}<span>Server</span><span className="hint">users, keys, health</span></Row>}
            {open.has(c.id) && <Buckets c={c} filter={wanted} at={setup ? undefined : at} onShow={(b) => show(c.id, b)} onMenu={(e, b) => onMenu(e, bucketMenu(c, b))} onSetup={() => setSetup(c)} />}
          </section>
        ))}
        {found.length > 0 && (
          <div className="s3-found">
            <span className="hint">Found on this computer</span>
            {found.map((c) => (
              <button key={c.id} className="s3-offer" onClick={() => setSetup(c)}>
                {icons.shared}<span><b>{c.name}</b><span className="hint">{c.found}</span></span><span className="db-button">Set Up…</span>
              </button>
            ))}
          </div>
        )}
        {all && !all.length && !found.length && <div className="db-note db-long">Nothing here yet. Add a connection to Amazon S3, Cloudflare R2 or any server that works like S3.</div>}
      </div>
    </>
  );
  return (
    <div className="database dbs s3" ref={place}>
      {!(beside && (narrow || !panels.left)) && <div className={beside ? "dbs-list" : "dbs-list alone"}>{list}</div>}
      {setup && (
        <Setup
          key={setup.id || "new"}
          root={root}
          old={setup}
          fresh={!all?.some((c) => c.id === setup.id)}
          onCancel={() => setSetup(undefined)}
          onDone={(id, bucket) => { setSetup(undefined); setOpen((o) => new Set([...o, id])); changed(id); void read(); if (bucket) show(id, bucket); }}
        />
      )}
      {!setup && at && now && !at.bucket && (
        <ServerPage key={`${at.id} ${at.turn}`} c={now} tab={at.tab as ServerTab} narrow={narrow} panels={panels} onPanels={setPanels} onBack={narrow ? () => setAt(undefined) : undefined} onSetup={() => setSetup(now)} onBucket={(b) => show(now.id, b)} onNew={() => setMaking(now)} onDelete={(b) => drop(now, b)} />
      )}
      {!setup && at && now && at.bucket && (
        <BucketPage key={`${at.id} ${at.bucket} ${at.turn}`} card={api} connection={now} all={all!} start={{ ...at, tab: at.tab as Tab }} narrow={narrow} panels={panels} onPanels={setPanels} onBack={narrow ? () => setAt(undefined) : undefined} onSetup={() => setSetup(now)} onDelete={() => drop(now, at.bucket)} />
      )}
      {making && <NewBucket c={making} onClose={() => setMaking(undefined)} onDone={(b) => { setMaking(undefined); setOpen((o) => new Set([...o, making.id])); changed(making.id); if (at?.id !== making.id || at.bucket) show(making.id, b); }} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

/** Local says nothing: it is what one works with. */
export const StageMark = ({ c, inList }: { c: Connection; inList?: boolean }) => c.stage === "local" || (c.name === STAGES[c.stage] && inList) ? null : <span className={`s3-stage ${c.stage}`}>{STAGES[c.stage]}</span>;

function Buckets({ c, filter, at, onShow, onMenu, onSetup }: { c: Connection; filter: string; at?: Place; onShow: (bucket: string) => void; onMenu: (e: MouseEvent, bucket: string) => void; onSetup: () => void }) {
  const { value, error, locked } = useS3(c.id, () => readBuckets(c.id));
  const [busy, setBusy] = useState(false);
  const again = () => { setBusy(true); void signIn(c.id).then(() => changed(c.id), fail).finally(() => setBusy(false)); };
  if (locked) return (
    <div className="db-connect">
      <span>{error}</span>
      <div className="db-buttons"><button className="db-button main" disabled={busy} onClick={again}>{busy ? "Waiting for your browser…" : "Sign In"}</button><button className="db-button" onClick={onSetup}>Settings…</button></div>
    </div>
  );
  if (error) return <div className="db-connect"><div className="db-error">{error}</div><div className="db-buttons"><button className="db-button" onClick={() => changed(c.id)}>Try Again</button><button className="db-button" onClick={onSetup}>Settings…</button></div></div>;
  if (!value) return <div className="db-note">Reading…</div>;
  const shown = value.filter((b) => b.name.toLowerCase().includes(filter));
  if (!shown.length) return <div className="db-note">{value.length ? "No bucket has that name." : "No buckets yet."}</div>;
  return shown.map((b) => (
    <Row key={b.name} depth={1} on={at?.id === c.id && at.bucket === b.name} into={{ id: c.id, bucket: b.name, prefix: "" }} onClick={() => onShow(b.name)} onMenu={(e) => onMenu(e, b.name)}>
      {icons.bucket}
      <span>{b.name}</span>
      {b.region !== c.region && <span className="hint">{b.region}</span>}
    </Row>
  ));
}

type RowProps = { depth: number; open?: boolean; on?: boolean; title?: string; /** Files can be dropped on it. */ into?: Place; onClick: () => void; onMenu: (e: MouseEvent) => void; onSettings?: () => void; children: ReactNode };
function Row({ depth, open, on, title, into, onClick, onMenu, onSettings, children }: RowProps) {
  return (
    <div className="row" aria-current={on || undefined} title={title} data-into={into && JSON.stringify(into)} style={{ paddingLeft: 8 + depth * 16 }} onClick={onClick} onContextMenu={onMenu}>
      <span className="db-chevron">{open !== undefined && chevron(open)}</span>
      {children}
      {onSettings && <button className="db-gear" title="Settings of this connection" aria-label="Settings of this connection" onClick={(e) => (e.stopPropagation(), onSettings())}>{icons.settings}</button>}
    </div>
  );
}

