/** Settings > Views: every saved view with its scope and sync, and the ones changed on two computers. */
import { useState } from "react";
import { ask, message } from "../dialog";
import { viewIcons } from "../icons";
import { baseName, useProject } from "../project";
import { dismissView, useSync } from "../sync/store";
import { Mark, type SyncMark } from "./marks";
import { changeGlobal, makeGlobal, placeView, removeView, syncNew, useGlobalViews, type ProjectViews, type View } from "./store";
import { sorted } from "../settings/order";
import { setting } from "../settings/store";

type Props = { project: ProjectViews; onChange: (next: ProjectViews) => void };

const fail = (e: unknown) => message(String(e), { title: "Views", kind: "error" });

export function ViewsPanel({ project, onChange }: Props) {
  const { root } = useProject();
  const global = useGlobalViews((e) => void fail(e));
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    void work().catch(fail).finally(() => setBusy(false));
  };

  const conflicted = new Set(sync.viewConflicts.map((c) => c.id));
  const mark = (view: View): SyncMark =>
    !view.synced ? "unsynced" : conflicted.has(view.id) ? "conflict" : sync.status.kind === "syncing" ? "syncing"
      : sync.status.kind === "offline" ? "offline" : "ok";
  const state = (view: View) => {
    if (!view.synced) return "this computer only";
    switch (mark(view)) {
      case "conflict": return "changed on two computers";
      case "syncing": return "syncing…";
      case "offline": return "offline, changes wait";
      default: return sync.viewsAt ? `up to date ${new Date(sync.viewsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "synced";
    }
  };

  const scope = (view: View, toGlobal: boolean) =>
    run(async () => {
      if (toGlobal) {
        const next = await makeGlobal(project, view, syncNew(setting("viewBar.syncNew")));
        if (next) onChange(next);
        return;
      }
      const sure = await ask(`Make “${view.name}” local to this project? Other projects and computers lose it.`, {
        title: "Make view local",
        okLabel: "Make Local",
      });
      if (sure) onChange(await placeView(project, view, false));
    });

  const toggleSync = (view: View) => run(async () => onChange(await placeView(project, view, true, !view.synced)));

  const remove = (view: View) =>
    run(async () => {
      const sure = await ask(`Delete the view “${view.name}”? The open cards stay.`, { title: "Delete view", okLabel: "Delete" });
      if (sure) onChange(await removeView(project, view));
    });

  const row = (view: View, isGlobal: boolean) => {
    const hides = !isGlobal && global.some((g) => g.name === view.name);
    return (
      <div className="view-row" key={view.id}>
        {viewIcons[view.icon] ?? viewIcons.layout}
        <span className="name">{view.name}</span>
        <span className="segmented" role="group" aria-label={`Scope of ${view.name}`}>
          <button className={isGlobal ? "" : "on"} disabled={busy} onClick={() => isGlobal && scope(view, false)}>This project</button>
          <button className={isGlobal ? "on" : ""} disabled={busy} onClick={() => !isGlobal && scope(view, true)}>All projects</button>
        </span>
        <button
          className="switch"
          role="switch"
          aria-label={`Sync ${view.name} between computers`}
          aria-checked={!!view.synced}
          disabled={busy || !isGlobal || (!sync.enabled && !view.synced)}
          title={!isGlobal ? "Make it global first" : !sync.enabled ? "Turn on Settings > Sync first" : "Sync between computers"}
          onClick={() => toggleSync(view)}
        />
        <span className={`state ${isGlobal && mark(view) === "conflict" ? "error" : ""}`}>
          {isGlobal && <Mark kind={mark(view)} />}
          {isGlobal ? state(view) : hides ? `hides the global “${view.name}” here` : "only here"}
        </span>
        <button className="action" disabled={busy} onClick={() => remove(view)}>Delete…</button>
      </div>
    );
  };

  const other = (id: string) => sync.viewConflicts.find((c) => c.id === id);
  return (
    <>
      <h3>All projects</h3>
      <p className="note">Change one in any project and it changes in every project and open window.</p>
      <div className="group views-list">
        {global.length === 0 && <div className="view-row"><span className="state">No view is global yet.</span></div>}
        {sorted(global, (view) => view.name).map((view) => row(view, true))}
      </div>
      <h3>This project · {baseName(root)}</h3>
      <div className="group views-list">
        {project.own.length === 0 && <div className="view-row"><span className="state">No view of this project.</span></div>}
        {sorted(project.own, (view) => view.name).map((view) => row(view, false))}
      </div>
      {sync.viewConflicts.length > 0 && (
        <>
          <h3>Changed on two computers</h3>
          <div className="group">
            {sync.viewConflicts.map((c) => (
              <div className="option" key={c.id}>
                <div className="about">
                  <div className="title">View “{c.name}”</div>
                  <p>
                    Using the layout from {c.winner === "here" ? "this computer" : "the other computer"}. The other one
                    was a view named “{c.other.name}”.
                  </p>
                </div>
                <div className="choices">
                  <button
                    className="action"
                    onClick={() => {
                      const view = { ...other(c.id)!.other, synced: true };
                      run(async () => {
                        await changeGlobal((list) => list.map((v) => (v.id === c.id ? view : v)));
                        dismissView(c.id);
                      });
                    }}
                  >
                    Use the other one
                  </button>
                  <button className="action" onClick={() => dismissView(c.id)}>Keep this one</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
