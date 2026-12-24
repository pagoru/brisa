/** The table of System Usage. A row of Brisa opens to what it is made of: see ProgramDetails.tsx. */
import type { DockviewApi } from "dockview-react";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { TaskAct } from "@brisa/parts/cards/TaskAct";
import { chevron } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { isLive, showRun, stopRun, useRuns } from "@brisa/parts/runs";
import { size } from "@brisa/parts/settings/storage";
import { fine, type Kind, type Part, type Program, speed } from "@brisa/parts/usage/data";
import { ProgramDetails } from "./ProgramDetails";
import type { Usage } from "@brisa/parts/usage/store";

const COLUMNS = [["name", "Program"], ["cpu", "CPU"], ["gpu", "GPU"], ["memory", "Memory"], ["disk", "Disk"]] as const;
type Column = (typeof COLUMNS)[number][0];
type Amount = Exclude<Column, "name">;

function written(id: Amount, value: number | undefined) {
  if (value === undefined) return "–";
  if (!value) return "0";
  return id === "memory" ? size(value) : id === "disk" ? (value < 1000 ? "0" : speed(value)) : fine(value);
}

export function Programs({ dock, usage, shown, now, range }: { dock: DockviewApi; usage: Usage; shown: Kind[]; now: number; range: number }) {
  const { root } = useProject();
  const [everything, setEverything] = useState(false);
  const [sort, setSort] = useState<Column>("cpu");
  const [open, setOpen] = useState<string>();
  const [over, setOver] = useState(false);
  const runs = useRuns(root);
  const columns = COLUMNS.filter(([id]) => id === "name" || (shown.includes(id) && (id !== "gpu" || usage.programs.some((it) => it.gpu !== undefined))));
  const amounts = columns.flatMap(([id]) => (id === "name" ? [] : [id]));
  const by: Column = columns.some(([id]) => id === sort) ? sort : "name";
  const list = usage.programs.filter((it) => everything || it.ours)
    .sort((a, b) => (by === "name" ? a.name.localeCompare(b.name) : (b[by] ?? 0) - (a[by] ?? 0) || b.memory - a.memory));
  // Rows stay where they are while one is open or pointed at, so that none moves away from the pointer. New ones go last.
  const order = useRef<{ by: string; ids: string[] }>({ by, ids: [] });
  const sorted = `${by} ${everything}`;
  if ((over || list.some((it) => it.id === open)) && order.current.by === sorted) {
    const places = new Map(order.current.ids.map((id, n) => [id, n]));
    list.sort((a, b) => (places.get(a.id) ?? places.size) - (places.get(b.id) ?? places.size));
  }
  order.current = { by: sorted, ids: list.map((it) => it.id) };

  const most = (id: Amount) => Math.max(id === "memory" ? 1e9 : id === "disk" ? 1e6 : 5, ...usage.programs.map((it) => it[id] ?? 0));
  const tops = amounts.map(most);
  const cells = (it: Program | Part): ReactNode => amounts.map((id, n) => (
    <td key={id} className="usage-bar" style={{ "--share": `${((it[id] ?? 0) / tops[n]) * 100}%` } as React.CSSProperties}>{written(id, it[id])}</td>
  ));
  return (
    <section className="usage-programs">
      <div className="usage-tabs" role="group" aria-label="Programs">
        <button aria-pressed={!everything} className={everything ? "" : "on"} onClick={() => setEverything(false)}>Brisa and its tasks</button>
        <button aria-pressed={everything} className={everything ? "on" : ""} onClick={() => setEverything(true)}>All programs</button>
      </div>
      <table onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
        <thead>
          <tr>
            {columns.map(([id, label]) => (
              <th key={id} aria-sort={by === id ? (id === "name" ? "ascending" : "descending") : undefined}>
                <button className={by === id ? "on" : ""} onClick={() => setSort(id)}>{label}</button>
              </th>
            ))}
            <th aria-label="Stop" />
          </tr>
        </thead>
        <tbody>
          {list.map((it) => {
            const run = runs.find((run) => run.id === it.run && isLive(run));
            const opens = it.parts.length > 0;
            const on = opens && it.id === open;
            const toggle = () => setOpen(on ? undefined : it.id);
            return (
              <Fragment key={it.id}>
                <tr data-ours={it.ours || undefined} data-open={on || undefined} onClick={opens ? toggle : undefined}>
                  <td>
                    <span className="usage-name">
                      {opens
                        ? <button className="usage-more" aria-expanded={on} aria-label={`More about ${it.name}`} onClick={(e) => (e.stopPropagation(), toggle())}>{chevron(on)}</button>
                        : <span className="usage-more" />}
                      <i data-ours={it.ours || undefined} />
                      {run
                        ? <button title={`Show the console of ${it.name}`} onClick={(e) => (e.stopPropagation(), showRun(dock, run.id))}>{it.name}</button>
                        : <span>{it.name}</span>}
                      <em title={it.detail}>{it.detail}</em>
                    </span>
                  </td>
                  {cells(it)}
                  <td>{run && <TaskAct kind="stop" stopping={run.state === "stopping"} name={it.name} onClick={() => stopRun(run.id)} />}</td>
                </tr>
                {on && it.parts.map((part) => (
                  <tr className="usage-part" data-ours key={part.name}>
                    <td><span className="usage-name"><span>{part.name}</span><em title={part.detail}>{part.detail}</em></span></td>
                    {cells(part)}
                    <td />
                  </tr>
                ))}
                {on && (
                  <tr className="usage-inside">
                    <td colSpan={columns.length + 1}><ProgramDetails program={it} moments={usage.history.get(it.id) ?? []} now={now} range={range} /></td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
