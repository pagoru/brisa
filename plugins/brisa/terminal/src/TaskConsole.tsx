/** A task's tab: a bar to stop it and run it again, over its console. Closing the tab leaves both as they are. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { useProject } from "@brisa/parts/project";
import { isLive, leaveRun, rerun, stopRun, useRuns } from "@brisa/parts/runs";
import { onSettings } from "@brisa/parts/settings/store";
import { TaskAct, useTime, WORDS } from "@brisa/parts/cards/TaskAct";
import { followMenu, linkServers, preferences } from "@brisa/parts/cards/terminalLook";

export function TaskConsole({ api, params }: IDockviewPanelProps<{ run?: string }>) {
  const { root, openPreview } = useProject();
  const run = useRuns(root).find((r) => r.id === params.run);
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuAt>();
  const time = useTime(run);
  const shown = run?.console;

  useEffect(() => {
    if (!shown) return;
    const { term, fit, host } = shown;
    // A hidden tab has no size: fitting it would shrink the console to nothing.
    const size = () => host.offsetHeight && fit.fit();
    const look = () => (Object.assign(term.options, preferences()), size());
    box.current!.append(host);
    look();
    const links = linkServers(term, openPreview);
    const closeMenu = followMenu(host, term, setMenu);
    const resize = new ResizeObserver(size);
    resize.observe(host);
    const active = api.onDidActiveChange((e) => e.isActive && term.focus());
    if (api.isActive) term.focus();
    const unfollow = onSettings(look);
    return () => {
      links.dispose();
      closeMenu();
      setMenu(undefined);
      resize.disconnect();
      active.dispose();
      unfollow();
      host.remove();
      leaveRun(params.run!);
    };
  }, [shown]);

  if (!run) return null;
  const live = isLive(run);
  const { name, command } = run.task;
  const act = (what: (id: string) => void) => () => {
    what(run.id);
    run.console.term.focus();
  };
  return (
    <div className="fill run-card">
      <div className="run-bar">
        <TaskAct kind={live ? "rerun" : "run"} name={name} onClick={act(rerun)} />
        {live && <TaskAct kind="stop" stopping={run.state === "stopping"} name={name} onClick={act(stopRun)} />}
        <span className="task-line">{command}</span>
        <span className="run-state">
          {WORDS[run.state]}
          {run.state === "failed" && ` with code ${run.code} after`}
          <span className="run-time">{time}</span>
        </span>
      </div>
      <div className="run-body" ref={box} />
      {menu && (
        <ContextMenu
          at={menu}
          onClose={() => {
            setMenu(undefined);
            run.console.term.focus();
          }}
        />
      )}
    </div>
  );
}
