/** Files in object storage: the connections with their buckets at the left, and the bucket that shows. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { failure } from "@brisa/parts/database/format";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "@brisa/parts/git/popups";
import { useSplit } from "@brisa/parts/git/Splitter";
import { chevron, icons } from "@brisa/parts/icons";
import { showSettings, useProject } from "@brisa/parts/project";
import { buckets as readBuckets, connections as readConnections, findAll, remove, removeBucket, save, signIn, trust, type Connection, type Place } from "./api";
import { BucketPage, type Tab } from "./BucketPage";
import { me as readMe, type Me } from "./admin";
import { NewBucket } from "./NewBucket";
import { ServerPage, type ServerTab } from "./Server";
import { empty, everywhere, hostOf, inEvery, isLocal, STAGES } from "./kinds";
import { Offers } from "./Offers";
import { Setup } from "./Setup";
import { changed, fail, usePanels, useS3 } from "./use";
import "@brisa/parts/database/database.css";
import "@brisa/parts/database/krv/krv.css";
import "@brisa/parts/database/krv/diagram.css";
import "./s3.css";

/** Less room than this shows the list or a bucket, not both. */
const NARROW = 640;

export function S3Card({ api }: IDockviewPanelProps) {
  const { root } = useProject();
  const [all, setAll] = useState<Connection[]>();
  const [found, setFound] = useState<Connection[]>([]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<Place & { /** Without a bucket it is the server itself. */ tab?: Tab | ServerTab; turn: number }>();
  const [setup, setSetup] = useState<Connection>(), [missing, setMissing] = useState(false);
  const [making, setMaking] = useState<Connection>();
  const [filter, setFilter] = useState("");
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  const [panels, setPanels] = usePanels();
  const { width, splitter } = useSplit("brisa:s3-list-width", 250, 140, 700);
  const place = useRef<HTMLDivElement>(null);

  const read = async () => {
    const [saved, seen] = await Promise.all([readConnections(root), findAll(root)]);
    setAll(saved);
    setFound(seen);
    return saved;
  };
  useEffect(() => {
    void read().then(async (saved) => {
      // The first look needs no click where it costs nothing and asks nothing. Others are only reached when asked.
      const free = saved.filter((c) => isLocal(c.endpoint) && c.keep !== "file" && c.keep !== "synced");
      const last = lastOf(root), first = free.find((c) => c.id === last?.id) ?? free.find((c) => !inEvery(c));
      if (!first) return;
      const buckets = await readBuckets(first.id).catch(() => undefined);
      if (!buckets) return;
      setOpen((now) => new Set([...now, first.id]));
      const bucket = buckets.find((b) => b.name === last?.bucket) ?? buckets[0];
      if (bucket) setAt((now) => now ?? { id: first.id, bucket: bucket.name, prefix: "", turn: 0 });
    }, fail);
    const synced = () => void read().catch(fail);
    addEventListener("brisa:s3-synced", synced);
    // Another window may have added one.
    addEventListener("focus", synced);
    return () => (removeEventListener("brisa:s3-synced", synced), removeEventListener("focus", synced));
  }, [root]);
  useEffect(() => { if (at?.bucket) localStorage.setItem(LAST + root, JSON.stringify({ id: at.id, bucket: at.bucket })); }, [at]);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => e.contentRect.width && setNarrow(e.contentRect.width < NARROW));
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, []);

  const show = (id: string, bucket: string, tab?: Tab | ServerTab, prefix = "") => (setUp(), setAt({ id, bucket, prefix, tab, turn: Date.now() }));
  const setUp = (c?: Connection, keys = false) => (setSetup(c), setMissing(keys));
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
      { label: "Connection…", run: () => setUp(empty()) },
      ...found.map((c) => ({ label: c.name, hint: c.found, run: () => setUp(c) })),
      ...(writes.length ? ["separator" as const, ...writes.map((c) => ({ label: "New Bucket…", hint: c.name, run: () => setMaking(c) }))] : []),
      "separator",
      { label: "Settings", run: () => showSettings("s3") },
    ] });
  };
  const spread = async (some: Connection[]) => {
    for (const c of some) {
      try {
        await save(root, everywhere(c));
        changed(c.id);
      } catch (e) {
        if (failure(e).kind === "cancelled") break;
        fail(e);
      }
    }
    await read();
  };
  const forget = async (c: Connection) => {
    if (!await confirm(`Remove ${c.name} from ${c.where === "all" ? "every project, also on your other computers when settings sync is on" : c.where === "here" ? "every project on this computer" : c.where === "team" ? "this project, for the whole team" : "this project"}${c.signIn === "typed" ? ", with its saved keys" : ""}? Its buckets and files are not touched.`, { title: "S3 Buckets", kind: "warning", okLabel: "Remove" })) return;
    await remove(root, c.id).catch(fail);
    if (at?.id === c.id) setAt(undefined);
    await read();
  };
  const connectionMenu = (c: Connection): MenuItem[] => [
    { label: "New Bucket…", disabled: c.readOnly, run: () => setMaking(c) },
    { label: "Refresh", run: () => changed(c.id) },
    "separator",
    { label: "Settings…", run: () => setUp(c) },
    ...(c.where === "project" || c.where === "here" ? [{ label: c.where === "here" ? "Use on All Computers…" : "Use in Every Project…", run: () => void spread([c]) }] : []),
    ...(c.where === "all" && c.signIn === "typed" && c.keep !== "synced" ? [{ label: "Encrypt and Sync Its Keys…", run: () => void spread([c]) }] : []),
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
  const sorted = [...all ?? []].sort((a, b) => Number(inEvery(a)) - Number(inEvery(b))), last = sorted.at(-1), groups = !!last && inEvery(last);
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
            {groups && (!i || inEvery(c) && !inEvery(sorted[i - 1])) && <div className="s3-group hint">{inEvery(c) ? "Every project" : "This project"}</div>}
            <Row depth={0} open={open.has(c.id)} title={c.kind === "aws" ? undefined : c.endpoint} onClick={() => toggle(c.id)} onMenu={(e) => onMenu(e, connectionMenu(c))} onSettings={() => setUp(c)}>
              {icons.shared}
              <b>{c.name}</b>
              <StageMark c={c} inList />
              <span className="hint">{hostOf(c)}</span>
            </Row>
            {open.has(c.id) && <Buckets c={c} filter={wanted} at={setup ? undefined : at} onNew={() => setMaking(c)} onShow={(b, tab) => show(c.id, b, tab)} onMenu={(e, b) => onMenu(e, bucketMenu(c, b))} onSetup={(keys) => setUp(c, keys)} />}
          </section>
        ))}
        {all && <Offers all={all} onSpread={spread} />}
        {found.length > 0 && (
          <div className="s3-found">
            <span className="hint">Found on this computer</span>
            {found.map((c) => (
              <button key={c.id} className="s3-offer" onClick={() => setUp(c)}>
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
      {!(beside && (narrow || !panels.left)) && <div className={beside ? "dbs-list" : "dbs-list alone"} style={beside ? { flexBasis: width } : undefined}>{list}</div>}
      {beside && !narrow && panels.left && splitter}
      {setup && (
        <Setup
          key={setup.id || "new"}
          root={root}
          old={setup}
          fresh={!all?.some((c) => c.id === setup.id)}
          missing={missing}
          onCancel={() => setUp()}
          onDone={(id, bucket) => { setUp(); setOpen((o) => new Set([...o, id])); changed(id); void read(); if (bucket) show(id, bucket); }}
        />
      )}
      {!setup && at && now && !at.bucket && (
        <ServerPage key={`${at.id} ${at.turn}`} c={now} tab={at.tab as ServerTab} narrow={narrow} panels={panels} onPanels={setPanels} onBack={narrow ? () => setAt(undefined) : undefined} onSetup={() => setUp(now)} onBucket={(b) => show(now.id, b)} onNew={() => setMaking(now)} onDelete={(b) => drop(now, b)} />
      )}
      {!setup && at?.bucket && now && (
        <BucketPage key={`${at.id} ${at.bucket} ${at.turn}`} card={api} connection={now} all={all!} start={at as Place & { tab?: Tab }} narrow={narrow} panels={panels} onPanels={setPanels} onBack={narrow ? () => setAt(undefined) : undefined} onSetup={() => setUp(now)} onDelete={() => drop(now, at.bucket)} />
      )}
      {making && <NewBucket c={making} onClose={() => setMaking(undefined)} onDone={(b) => { setMaking(undefined); setOpen((o) => new Set([...o, making.id])); changed(making.id); show(making.id, b); }} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

const LAST = "brisa:s3-last ";
/** The bucket that showed last in a project, on this computer. */
const lastOf = (root: string): { id: string; bucket: string } | undefined => JSON.parse(localStorage.getItem(LAST + root) ?? "null") ?? undefined;

/** Who the keys are, on a server that can be managed, or why it cannot. Nothing on the services of others. */
export const useWho = (c: Connection) => useS3<Me | undefined>(c.id, () => c.kind === "other" ? readMe(c.id) : Promise.resolve(undefined), ["me"]);
export const useMe = (c: Connection): Me | undefined => useWho(c).value;

/** Local says nothing: it is what one works with. */
export const StageMark = ({ c, inList }: { c: Connection; inList?: boolean }) => c.stage === "local" || (c.name === STAGES[c.stage] && inList) ? null : <span className={`s3-stage ${c.stage}`}>{STAGES[c.stage]}</span>;

function Buckets({ c, filter, at, onNew, onShow, onMenu, onSetup }: { c: Connection; filter: string; at?: Place; onNew: () => void; onShow: (bucket: string, tab?: ServerTab) => void; onMenu: (e: MouseEvent, bucket: string) => void; onSetup: (keys?: boolean) => void }) {
  const { root } = useProject();
  const { value, error, kind } = useS3(c.id, () => readBuckets(c.id));
  const { value: who, error: unmanaged } = useWho(c);
  const [busy, setBusy] = useState(false);
  const again = () => { setBusy(true); void signIn(c.id).then(() => changed(c.id), fail).finally(() => setBusy(false)); };
  if (kind === "untrusted" || kind === "keys") return (
    <div className="db-connect">
      <span>{error}</span>
      <div className="db-buttons">
        {kind === "keys" ? <button className="db-button main" onClick={() => onSetup(true)}>Type Them…</button> : <button className="db-button main" onClick={() => void trust(root, c.id).then(() => changed(c.id), fail)}>Connect</button>}
        <button className="db-button" onClick={() => onSetup()}>Settings…</button>
      </div>
    </div>
  );
  if (kind === "secrets") return (
    <div className="db-connect">
      <span>{error}</span>
      <div className="db-buttons"><button className="db-button main" disabled={busy} onClick={again}>{busy ? "Waiting for your browser…" : "Sign In"}</button><button className="db-button" onClick={() => onSetup()}>Settings…</button></div>
    </div>
  );
  if (error) return <div className="db-connect"><div className="db-error">{error}</div><div className="db-buttons"><button className="db-button" onClick={() => changed(c.id)}>Try Again</button><button className="db-button" onClick={() => onSetup()}>Settings…</button></div></div>;
  if (!value) return <div className="db-note">Reading…</div>;
  const shown = value.filter((b) => b.name.toLowerCase().includes(filter));
  return <>
    {(who || unmanaged) && !filter && <Row depth={1} on={at?.id === c.id && !at.bucket} onClick={() => onShow("")} onMenu={(e) => e.preventDefault()}>{icons.server}<span>Server</span><span className="hint">{who?.admin ? "users, keys, permissions" : who ? "only for its admin" : "cannot be managed"}</span></Row>}
    {!shown.length && value.length > 0 && <div className="db-note">No bucket has that name.</div>}
    {!value.length && (
      <div className="db-connect">
        <span>{who?.admin || c.kind !== "other" ? "No buckets yet." : "No buckets, or none that these keys may see."}{c.readOnly && " This connection is read only, so none can be made here."}</span>
        <div className="db-buttons">{c.readOnly ? <button className="db-button" onClick={() => onSetup()}>Settings…</button> : <button className="db-button main" onClick={onNew}>New Bucket…</button>}</div>
      </div>
    )}
    {shown.map((b) => (
    <Row key={b.name} depth={1} on={at?.id === c.id && at.bucket === b.name} into={{ id: c.id, bucket: b.name, prefix: "" }} onClick={() => onShow(b.name)} onMenu={(e) => onMenu(e, b.name)}>
      {icons.bucket}
      <span>{b.name}</span>
      {b.region !== c.region && <span className="hint">{b.region}</span>}
    </Row>
    ))}
  </>;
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

