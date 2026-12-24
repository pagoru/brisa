/** What an open row of System Usage shows below its parts: its last minutes, when the window was slow, and facts. */
import { useEffect, useRef, useState } from "react";
import { invoke } from "@brisa/parts/invoke";
import { size } from "@brisa/parts/settings/storage";
import { fine, longTime, type Moment, PAUSE_MS, type Program, roundUp, unbroken } from "@brisa/parts/usage/data";
import { LONG_MS, tellsWaits, useWaits } from "@brisa/parts/usage/waits";

/** Of its processes together. Absent is what the system does not tell. */
type Details = { runs: number; cpuTime: number; read: number; written: number; threads?: number; files?: number; watched?: number };

const W = 300;
const H = 60;
const SHOWN_WAITS = 4;
const count = (value: number) => value.toLocaleString("en-US");
const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });

function useDetails(pids: number[], now: number) {
  const [details, setDetails] = useState<Details>();
  const last = useRef(0);
  useEffect(() => {
    const mine = ++last.current;
    void invoke<Details>("usage_details", { pids }).then((it) => mine === last.current && setDetails(it), () => {});
    // Asked again with each sample, not for each new list of the same processes.
  }, [now]);
  return details;
}

type ChartProps = { label: string; points: [at: number, value: number][]; now: number; range: number; least: number; write: (value: number) => string };

function SmallChart({ label, points, now, range, least, write }: ChartProps) {
  const top = roundUp(Math.max(least, ...points.map(([, value]) => value)));
  const x = (at: number) => (W - ((now - at) / range) * W).toFixed(1);
  const parts = unbroken(points.map(([at, value]) => ({ at, value })), PAUSE_MS).filter((it) => it.length > 1);
  return (
    <section>
      <h4>{label}<span>{write(top)}</span></h4>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ${write(points.at(-1)?.[1] ?? 0)} now`}>
        <line className="usage-grid" x1={0} x2={W} y1={0} y2={0} />
        <line className="usage-grid" x1={0} x2={W} y1={H} y2={H} />
        {parts.map((part) => (
          <path key={part[0].at} className="usage-ours" d={`M${x(part[0].at)},${H}L${part.map((it) => `${x(it.at)},${(H - (it.value / top) * H).toFixed(1)}`).join("L")}L${x(part[part.length - 1].at)},${H}Z`} />
        ))}
      </svg>
    </section>
  );
}

function Waits() {
  const waits = useWaits();
  return (
    <section>
      <h4>Kept you waiting{waits.length > SHOWN_WAITS && <span>{waits.length} times</span>}</h4>
      {waits.length === 0 ? <p>Never for over 50 ms</p> : (
        <ul className="usage-waits">
          {waits.slice(0, SHOWN_WAITS).map((it) => <li key={it.at} data-long={it.ms >= LONG_MS || undefined}><b>{it.ms} ms</b><span>{it.what}</span><em>{clock(it.at)}</em></li>)}
        </ul>
      )}
    </section>
  );
}

export function ProgramDetails({ program, moments, now, range }: { program: Program; moments: Moment[]; now: number; range: number }) {
  const details = useDetails(program.parts.flatMap((it) => it.pids), now);
  const recent = moments.filter((it) => it.at >= now - range);
  const facts: [string, string][] = details ? [
    ["Running for", longTime(details.runs)],
    ["Processor time", longTime(details.cpuTime)],
    ["Threads", details.threads && count(details.threads)],
    ["Open files", details.files && count(details.files)],
    ["Folders and files watched", details.watched && count(details.watched)],
    ["Elements on screen", program.itself ? count(document.getElementsByTagName("*").length) : undefined],
    ["Read from disk", size(details.read)],
    ["Written to disk", size(details.written)],
  ].flatMap(([name, value]) => (value ? [[name, value] as [string, string]] : [])) : [];
  return (
    <div className="usage-details">
      <div className="usage-small">
        <SmallChart label="CPU" points={recent.map((it) => [it.at, it.cpu])} now={now} range={range} least={2} write={fine} />
        <SmallChart label="Memory" points={recent.map((it) => [it.at, it.memory])} now={now} range={range} least={50e6} write={size} />
        {program.itself && tellsWaits() && <Waits />}
      </div>
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  );
}
