/** The System Usage card: what the computer uses over time, and which programs use it. */
import { useMemo, useState } from "react";
import { TaskAct } from "../cards/TaskAct";
import { useProject } from "../project";
import { isLive, showRun, stopRun, useRuns } from "../runs";
import { size } from "../settings/storage";
import { useSettings } from "../settings/store";
import type { DockviewApi, IDockviewPanelProps } from "dockview-react";
import { averaged, gigabytes, gpuLabels, type Gpu, isFull, type Kind, level, type Machine, percent, type Program, roundUp, type Sample, speed, unbroken } from "./data";
import { Meter, oursOf, shownKinds } from "./UsageRail";
import { type Usage, useUsage } from "./store";
import "./usage.css";

const RANGES = [["1 min", 60_000], ["10 min", 600_000], ["1 hour", 3_600_000]] as const;
const POINTS = 120;
/** Without numbers for longer than this, the charts show a hole. */
const PAUSE_MS = 15_000;
const W = 600;
const H = 100;

/** Seconds matter in the last minute, not in the last hour. */
const clock = (at: number, range: number) =>
  new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: range < 3_600_000 ? "2-digit" : undefined });

/** `gpu` says which one, for the kind of that name. */
type ChartProps = { points: Sample[]; kind: Kind; gpu?: number; machine: Machine; now: number; range: number; pointed?: number; onPoint: (at?: number) => void };

function Chart({ points, kind, gpu, machine, now, range, pointed, onPoint }: ChartProps) {
  // The disk's meter is its space; its chart is what it reads and writes.
  const share = (it: Sample) => (kind === "gpu" ? it.gpus[gpu!] : it[kind]);
  const found = points.filter(share);
  const top = kind === "memory" ? machine.memory
    : kind === "disk" ? roundUp(Math.max(1e6, ...found.map((it) => it.disk.all)))
    : 100;
  const x = (at: number) => W - ((now - at) / range) * W;
  const y = (value: number) => H - (Math.min(value, top) / top) * H;
  const parts = unbroken(found, Math.max(PAUSE_MS, (range / POINTS) * 3));
  const line = (part: Sample[], pick: "ours" | "all") => part.map((it) => `${x(it.at).toFixed(1)},${y(share(it)![pick] ?? 0).toFixed(1)}`);
  const area = (points: string[], below: string[]) => (points.length > 1 ? `M${points.join("L")}L${[...below].reverse().join("L")}Z` : "");
  const lines = parts.map((part) => ({ all: line(part, "all"), ours: line(part, "ours"), floor: part.map((it) => `${x(it.at).toFixed(1)},${H}`) }));
  const scale = (value: number) => (kind === "memory" ? `${Math.round(value / 1e9)} GB` : kind === "disk" ? speed(value).replace(".0", "") : `${value}%`);
  return (
    <div className="usage-chart">
      <div className="usage-scale"><span>{scale(top)}</span><span>0</span></div>
      <div
        className="usage-plot"
        onPointerLeave={() => onPoint(undefined)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const at = now - range + ((e.clientX - box.left) / box.width) * range;
          const nearest = found.reduce<Sample | undefined>((best, it) => (!best || Math.abs(it.at - at) < Math.abs(best.at - at) ? it : best), undefined);
          onPoint(nearest?.at);
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {[0, 0.5, 1].map((at) => <line key={at} className="usage-grid" x1={0} x2={W} y1={at * H} y2={at * H} />)}
          {lines.map(({ all, ours, floor }, n) => (
            <g key={n}>
              <path className="usage-rest" d={area(all, ours)} />
              <path className="usage-ours" d={area(ours, floor)} />
              <polyline className="usage-line" points={all.join(" ")} />
            </g>
          ))}
          {pointed !== undefined && <line className="usage-cursor" x1={x(pointed)} x2={x(pointed)} y1={0} y2={H} />}
        </svg>
      </div>
    </div>
  );
}

/** An integrated GPU has none of its own. */
function memoryOf({ integrated, memory }: Gpu) {
  const { used, size } = memory!;
  return `${gigabytes(used)}${size ? ` of ${gigabytes(size)}` : ""} ${integrated ? "shared" : "VRAM"}`;
}

function Panel({ kind, gpu, label, usage, sample, limit, ...chart }: Omit<ChartProps, "machine"> & { label: string; usage: Usage; sample: Sample; limit: number }) {
  const { machine } = usage;
  const share = level(kind, sample, machine, gpu);
  const graphics = gpu === undefined ? undefined : machine.gpus[gpu];
  const full = !!share && isFull(kind, share.all, limit);
  const about = { cpu: `${machine.cpu}, ${machine.cores} threads`, gpu: graphics ? `${graphics.name}${graphics.integrated && label === "GPU" ? ", integrated" : ""}` : "", memory: gigabytes(machine.memory), disk: machine.disk.name }[kind];
  const facts = !share ? []
    : kind === "cpu" ? [oursOf(share, percent)]
    : kind === "gpu" ? [oursOf(share, percent), ...(graphics?.memory ? [memoryOf(graphics)] : [])]
    : kind === "memory" ? [`${gigabytes(sample.memory.all)} used`, oursOf(sample.memory, gigabytes)]
    : [`${gigabytes(machine.disk.free)} free of ${gigabytes(machine.disk.size)}`];
  return (
    <section className="usage-panel" data-kind={kind}>
      <header><h3>{label}</h3><span title={about}>{about}</span></header>
      <div className="usage-now">
        <strong data-full={full || undefined}>{share ? percent(share.all) : "–"}</strong>
        <span>{facts.filter(Boolean).map((it) => <span key={it}>{it}</span>)}</span>
        {full && <span className="usage-warn">{kind === "disk" ? "Almost full" : "Almost used up"}</span>}
      </div>
      {kind === "disk" && share && <Meter {...share} full={full} />}
      {kind === "disk" && <div className="usage-activity"><span>Reading and writing</span><span>{[speed(sample.disk.all), oursOf(sample.disk, speed)].filter(Boolean).join(", ")}</span></div>}
      {share ? <Chart kind={kind} gpu={gpu} machine={machine} {...chart} /> : <p className="usage-none">{kind === "gpu" ? graphics ? "This GPU does not tell how busy it is." : "No GPU was found." : "The system does not tell."}</p>}
    </section>
  );
}

const COLUMNS = [["name", "Program"], ["cpu", "CPU"], ["gpu", "GPU"], ["memory", "Memory"], ["disk", "Disk"]] as const;
type Column = (typeof COLUMNS)[number][0];

function Programs({ dock, usage, shown }: { dock: DockviewApi; usage: Usage; shown: Kind[] }) {
  const { root } = useProject();
  const [everything, setEverything] = useState(false);
  const [sort, setSort] = useState<Column>("cpu");
  const runs = useRuns(root);
  const columns = COLUMNS.filter(([id]) => id === "name" || (shown.includes(id) && (id !== "gpu" || usage.programs.some((it) => it.gpu !== undefined))));
  const by: Column = columns.some(([id]) => id === sort) ? sort : "name";
  const list = usage.programs.filter((it) => everything || it.ours)
    .sort((a, b) => (by === "name" ? a.name.localeCompare(b.name) : (b[by] ?? 0) - (a[by] ?? 0) || b.memory - a.memory));
  const most = (id: Exclude<Column, "name">) => Math.max(id === "memory" ? 1e9 : id === "disk" ? 1e6 : 5, ...usage.programs.map((it) => it[id] ?? 0));
  const text = (it: Program, id: Exclude<Column, "name">) =>
    it[id] === undefined ? "–" : id === "memory" ? size(it.memory) : id === "disk" ? (it.disk < 1000 ? "0" : speed(it.disk)) : it[id] ? percent(it[id]!) : "0";
  return (
    <section className="usage-programs">
      <div className="usage-tabs" role="group" aria-label="Programs">
        <button aria-pressed={!everything} className={everything ? "" : "on"} onClick={() => setEverything(false)}>Brisa and its tasks</button>
        <button aria-pressed={everything} className={everything ? "on" : ""} onClick={() => setEverything(true)}>All programs</button>
      </div>
      <table>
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
            return (
              <tr key={it.id} data-ours={it.ours || undefined}>
                <td>
                  <span className="usage-name">
                    <i data-ours={it.ours || undefined} />
                    {run
                      ? <button title={`Show the console of ${it.name}`} onClick={() => showRun(dock, run.id)}>{it.name}</button>
                      : <span>{it.name}</span>}
                    <em title={it.detail}>{it.detail}</em>
                  </span>
                </td>
                {columns.slice(1).map(([id]) => (
                  <td key={id} className="usage-bar" style={{ "--share": `${((it[id as "cpu"] ?? 0) / most(id as "cpu")) * 100}%` } as React.CSSProperties}>{text(it, id as "cpu")}</td>
                ))}
                <td>{run && <TaskAct kind="stop" stopping={run.state === "stopping"} name={it.name} onClick={() => stopRun(run.id)} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function UsageCard({ containerApi }: IDockviewPanelProps) {
  const usage = useUsage();
  const { values } = useSettings();
  const [range, setRange] = useState<number>(RANGES[1][1]);
  const [pointed, setPointed] = useState<number>();
  const now = usage?.samples.at(-1)?.at ?? 0;
  const points = useMemo(() => (usage ? averaged(usage.samples, now, range, POINTS) : []), [usage, range]);
  if (!usage) return <div className="center">Reading…</div>;
  const at = points.find((it) => it.at === pointed);
  const sample = at ?? usage.samples[usage.samples.length - 1];
  const shown = shownKinds(values);
  const labels = gpuLabels(usage.machine.gpus);
  const panels = shown.flatMap<{ id: Kind; label: string; gpu?: number }>((it) => (it.id === "gpu" && labels.length ? labels.map((label, gpu) => ({ id: it.id, label, gpu })) : [it]));
  return (
    <div className="usage">
      <div className="usage-head">
        <div className="usage-tabs" role="group" aria-label="Time">
          {RANGES.map(([label, ms]) => <button key={ms} aria-pressed={range === ms} className={range === ms ? "on" : ""} onClick={() => setRange(ms)}>{label}</button>)}
        </div>
        <span className="usage-time">{at ? clock(at.at, range) : "Now"}</span>
        <span className="usage-legend"><span><i data-ours />Brisa and its tasks</span><span><i />Other programs</span></span>
      </div>
      <div className="usage-body">
        {shown.length === 0 && <div className="center">Settings &gt; System usage has everything turned off.</div>}
        <div className="usage-panels">
          {panels.map(({ id, label, gpu }) => (
            <Panel key={label} kind={id} gpu={gpu} label={label} usage={usage} sample={sample} limit={values["usage.warnAt"]} points={points} now={now} range={range} pointed={at?.at} onPoint={setPointed} />
          ))}
        </div>
        <Programs dock={containerApi} usage={usage} shown={shown.map((it) => it.id)} />
      </div>
    </div>
  );
}
