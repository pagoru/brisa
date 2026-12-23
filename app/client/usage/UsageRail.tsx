/** The live bars of the rail's button, what hovering it shows, and the numbers in the header. */
import type { DockviewApi } from "dockview-react";
import { showUsage } from "../project";
import { useSettings } from "../settings/store";
import type { Values } from "../settings/schema";
import { gigabytes, isFull, type Kind, kinds, level, percent, speed } from "./data";
import { useUsage, type Usage } from "./store";
import "./usage.css";

export const shownKinds = (values: Values) => kinds.filter(({ id }) => values[`usage.${id}`]);

/** One bar: Brisa's share in blue, the rest of the computer in gray, or all red when it is nearly full. */
export function Meter({ ours, all, full }: { ours: number; all: number; full: boolean }) {
  return (
    <span className="usage-meter" data-full={full || undefined}>
      <i style={{ "--part": `${ours}%` } as React.CSSProperties} />
      <i style={{ "--part": `${Math.max(0, all - ours)}%` } as React.CSSProperties} />
    </span>
  );
}

function useLevels() {
  const usage = useUsage();
  const { values } = useSettings();
  if (!usage) return { usage, levels: [] };
  const last = usage.samples[usage.samples.length - 1];
  const levels = shownKinds(values).map((kind) => {
    const share = level(kind.id, last, usage.machine);
    return { ...kind, share, full: !!share && isFull(kind.id, share.all, values["usage.warnAt"]) };
  });
  return { usage, last, levels };
}

/** Bars from the bottom up, in the order CPU, GPU, memory, disk. */
export function UsageIcon() {
  const { levels } = useLevels();
  const told = levels.filter((it) => it.share);
  const text = told.map((it) => `${it.label} ${percent(it.share!.all)}`).join(", ");
  return (
    <span className="usage-icon" role="img" aria-label={text || "System usage"}>
      {(told.length ? told : levels).map((it) => <Meter key={it.id} ours={it.share?.ours ?? 0} all={it.share?.all ?? 0} full={it.full} />)}
      {!levels.length && kinds.map((it) => <Meter key={it.id} ours={0} all={0} full={false} />)}
    </span>
  );
}

function detail(kind: Kind, { machine, samples }: Usage) {
  const last = samples[samples.length - 1];
  if (kind === "cpu") return `Brisa ${percent(last.cpu.ours)}`;
  if (kind === "gpu") return last.gpu ? `Brisa ${percent(last.gpu.ours)}` : "";
  if (kind === "memory") return `${gigabytes(last.memory.all)} of ${gigabytes(machine.memory)}`;
  return `${gigabytes(machine.disk.free)} free`;
}

/** In place of the button's name: the numbers, and what uses the most. */
export function UsageHover() {
  const { usage, last, levels } = useLevels();
  if (!usage || !last) return null;
  // What fills the memory may be no part of Brisa.
  const crowded = levels.some((it) => it.id === "memory" && it.full);
  const top = usage.programs.filter((it) => crowded || it.ours).sort((a, b) => (crowded ? 0 : b.cpu - a.cpu) || b.memory - a.memory).slice(0, 3);
  return (
    <span className="usage-hover" aria-hidden>
      <b>System Usage</b>
      <span className="usage-levels">
        {levels.map(({ id, label, share, full }) => (
          <span className="usage-level" key={id}>
            <span>{label}</span>
            {share ? <Meter {...share} full={full} /> : <em>No numbers</em>}
            <strong data-full={full || undefined}>{share && percent(share.all)}</strong>
            <em>{detail(id, usage)}</em>
          </span>
        ))}
      </span>
      {top.length > 0 && (
        <span className="usage-top">
          <em>{crowded ? "Using the most memory" : "Busiest in Brisa"}</em>
          {top.map((it) => (
            <span key={it.id}>
              <span>{it.name}</span>
              <em>{percent(it.cpu)}</em>
              <em>{gigabytes(it.memory)}</em>
            </span>
          ))}
        </span>
      )}
      <em>Disk activity {speed(last.disk.all)}. Click for charts.</em>
    </span>
  );
}

/** The header's numbers, when `usage.header` is on. */
export function UsageHeader({ dock }: { dock: React.RefObject<DockviewApi | null> }) {
  const { levels } = useLevels();
  const told = levels.filter((it) => it.share);
  if (!told.length) return null;
  return (
    <button className="usage-header" title="System Usage" onClick={() => dock.current && showUsage(dock.current)}>
      {told.map(({ id, label, share, full }) => (
        <span key={id} data-full={full || undefined}>
          <em>{id === "memory" ? "RAM" : label}</em>
          {percent(share!.all)}
        </span>
      ))}
    </button>
  );
}
