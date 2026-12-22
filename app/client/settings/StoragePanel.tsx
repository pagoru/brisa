/** Settings > Storage: how much disk each cache and download of Brisa takes, and clearing them. See docs/storage.md. */
import { invoke } from "@tauri-apps/api/core";
import { Fragment, useEffect, useReducer, useRef, useState } from "react";
import { storageClear, storageUsage, type StorageItem } from "../backend";
import { ask, choose, message } from "../dialog";
import { clearProblemsCache } from "../editor/typescript";
import { clearHistory } from "../http/store";
import { chevron } from "../icons";
import { INSTALLED } from "../languages/install";
import { onStatus, statusOf, stopServer } from "../lsp/session";
import { baseName, useProject } from "../project";
import { recentPaths } from "../recent";
import { clearRuns } from "../workflows";
import { clearable, clearAllText, free, leaves, SERVERS, size, storageGroups, total, type Entry, type Row } from "./storage";

/** Items the window also holds in memory have their own way to be cleared. */
async function clearItem(root: string, { id, used }: Entry) {
  if (id === "problems") await clearProblemsCache();
  else if (id === "http") await clearHistory(root);
  else if (id === "runs") await clearRuns(root);
  else if (id === "chrome") await invoke("chrome_clear");
  else {
    if (id.startsWith("server:") && used) await stopServer(SERVERS[id.slice("server:".length)].id);
    await storageClear(id);
    if (/^(server|runtime):/.test(id)) window.dispatchEvent(new Event(INSTALLED));
  }
}

export function StoragePanel({ open }: { open: boolean }) {
  const { root } = useProject();
  const [found, setFound] = useState<StorageItem[]>();
  const [calculating, setCalculating] = useState(true);
  const [clearing, setClearing] = useState<string[]>([]);
  /** Bytes freed by item, since the last refresh. */
  const [freed, setFreed] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [folded, setFolded] = useState<string[]>([]);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** Only the newest answer counts. */
  const asked = useRef(0);
  useEffect(() => onStatus(redraw), []);

  const measure = async () => {
    const mine = ++asked.current;
    const items = await storageUsage(root, [root, ...recentPaths()]);
    if (mine === asked.current) setFound(items);
    return items;
  };
  const refresh = () => {
    setCalculating(true);
    setFreed({});
    setNote("");
    const done = measure().catch((e) => message(String(e), { title: "Storage", kind: "error" }));
    const mine = asked.current;
    void done.finally(() => mine === asked.current && setCalculating(false));
  };
  useEffect(() => {
    if (open) refresh();
  }, [open, root]);

  const groups = storageGroups(found ?? [], baseName(root), (id) => statusOf(root, id).state === "running");
  const all = leaves(groups);
  const targets = clearable(groups);
  const possible = total([...targets.caches, ...targets.downloads], free);
  const busy = calculating || clearing.length > 0;

  const clear = async (list: Entry[]) => {
    setClearing(list.map((it) => it.id));
    setNote("");
    const failed: string[] = [];
    for (const it of list) await clearItem(root, it).catch((e) => failed.push(`${it.name}: ${e}`));
    try {
      const now = await measure();
      const gone = list.map((it) => [it.id, Math.max(0, it.size - (now.find((n) => n.id === it.id)?.size ?? 0))] as const);
      setFreed((old) => ({ ...old, ...Object.fromEntries(gone) }));
      setNote(`Freed ${size(gone.reduce((sum, [, bytes]) => sum + bytes, 0))}.`);
    } catch (e) {
      failed.push(String(e));
    }
    setClearing([]);
    if (failed.length) await message(failed.join("\n"), { title: "Storage", kind: "error" });
  };

  const clearOne = async (it: Entry) => {
    if (it.ask && !(await ask(`This frees ${size(free(it))}. ${it.ask}`, { title: `Clear ${it.name}`, okLabel: "Clear" }))) return;
    await clear([it]);
  };

  const clearAll = async () => {
    const { caches, downloads } = targets;
    const labels = ["Cancel", ...(caches.length && downloads.length ? ["Only Caches"] : []), "Clear All"];
    const answer = await choose(clearAllText(targets), { title: "Clear all" }, labels, "Cancel");
    if (answer !== "Cancel") await clear(answer === "Clear All" ? [...caches, ...downloads] : caches);
  };

  const sizeOf = (it: StorageItem) => <span className="size">{calculating ? "…" : size(it.size)}</span>;
  const about = (it: Entry) => (
    <div className="about">
      <div className="title">
        {it.name}
        {it.badge && <span className={`badge ${it.badge[1]}`}>{it.badge[0]}</span>}
      </div>
      {it.text && <p>{it.text}</p>}
      {it.text && it.path && <code>{it.path}</code>}
      {it.busy && <p className="override">An update is being built. Clear it when it finishes.</p>}
    </div>
  );
  const end = (it: Entry) => (
    <div className="storage-end">
      {!!freed[it.id] && <span className="freed">Freed {size(freed[it.id])}</span>}
      {sizeOf(it)}
      <button className="setting-button" aria-label={`Clear ${it.name}`} disabled={busy || it.busy || free(it) <= 0} onClick={() => void clearOne(it)}>
        {clearing.includes(it.id) ? "Clearing…" : it.ask ? "Clear…" : "Clear"}
      </button>
    </div>
  );
  const row = (it: Row) => {
    if (!it.items) return <div className="option" key={it.id}>{about(it)}{end(it)}</div>;
    const shown = it.items.length > 0 && !folded.includes(it.id);
    return (
      <Fragment key={it.id}>
        <div className="option">
          {about(it)}
          <div className="storage-end">
            {sizeOf(it)}
            <button
              className="setting-button fold"
              aria-expanded={shown}
              disabled={!it.items.length}
              onClick={() => setFolded(shown ? [...folded, it.id] : folded.filter((id) => id !== it.id))}
            >
              {chevron(shown)} {it.items.length ? `${it.items.length} installed` : "None"}
            </button>
          </div>
        </div>
        {shown && it.items.map((item) => <div className="option sub" key={item.id}>{about(item)}{end(item)}</div>)}
      </Fragment>
    );
  };

  return (
    <div className="storage">
      <div className="group">
        <div className="option">
          <div className="about">
            <div className="title">
              {calculating ? <><span className="spinner" /> Calculating…</> : `${size(total(all))} on this computer`}
            </div>
            <p>
              {calculating ? "Reading the size of each folder. You can keep using Brisa."
                : note || (possible ? `Clear all can free ${size(possible)}.` : "There is nothing to clear.")}
            </p>
          </div>
          <div className="storage-end">
            <button className="setting-button" disabled={busy} onClick={refresh}>Refresh</button>
            <button className="setting-button" disabled={busy || !possible} onClick={() => void clearAll()}>Clear all…</button>
          </div>
        </div>
      </div>
      {found && groups.map((group) => (
        <Fragment key={group.id}>
          <h3>
            {group.title}
            <span className="subtotal">{!calculating && size(total(leaves([group])))}</span>
          </h3>
          <p className="lead">{group.about}</p>
          <div className="group">{group.rows.map(row)}</div>
        </Fragment>
      ))}
    </div>
  );
}
