/** The System Usage card: what the computer uses over time, and which programs use it. */
import { useMemo, useState } from "react";
import { useSettings } from "@brisa/parts/settings/store";
import type { IDockviewPanelProps } from "dockview-react";
import { averaged, gigabytes, gpuLabels, type Gpu, isFull, type Kind, level, type Machine, PAUSE_MS, percent, roundUp, type Sample, speed, unbroken } from "@brisa/parts/usage/data";
import { Programs } from "./Programs";
import { Meter, oursOf, shownKinds } from "@brisa/parts/usage/UsageRail";
import { type Usage, useUsage } from "@brisa/parts/usage/store";
import "@brisa/parts/usage/usage.css";

const RANGES = [["1 min", 60_000], ["10 min", 600_000], ["1 hour", 3_600_000]] as const;
const POINTS = 120;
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
        <Programs dock={containerApi} usage={usage} shown={shown.map((it) => it.id)} now={now} range={range} />
      </div>
    </div>
  );
}
