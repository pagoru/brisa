/** The live bars of the rail's button, what hovering it shows, and the numbers in the header. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState } from "react";
import { ContextMenu, type MenuAt } from "../git/popups";
import { showSettings, showUsage } from "../project";
import { update, useSettings } from "../settings/store";
import type { Values } from "../settings/schema";
import { gigabytes, gpuLabels, isFull, type Kind, kinds, level, percent, type Share, speed } from "./data";
import { measureFor, useUsage, type Usage } from "./store";
import { watchWaits } from "./waits";
import "./usage.css";

export const shownKinds = (values: Values) => kinds.filter(({ id }) => values[`usage.${id}`]);

/** One bar: Brisa's share in blue, the rest of the computer in gray, or all red when it is nearly full. */
export function Meter({ ours = 0, all, full }: { ours?: number; all: number; full: boolean }) {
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
      {(told.length ? told : levels).map((it) => <Meter key={it.id} ours={it.share?.ours} all={it.share?.all ?? 0} full={it.full} />)}
      {!levels.length && kinds.map((it) => <Meter key={it.id} ours={0} all={0} full={false} />)}
    </span>
  );
}

/** Empty when the system does not tell what Brisa uses. */
export const oursOf = (share: Share | undefined, write: (value: number) => string) => (share?.ours === undefined ? "" : `Brisa ${write(share.ours)}`);

function detail(kind: Kind, { machine, samples }: Usage, share: Share | undefined) {
  const last = samples[samples.length - 1];
  if (kind === "cpu" || kind === "gpu") return oursOf(share, percent);
  if (kind === "memory") return `${gigabytes(last.memory.all)} of ${gigabytes(machine.memory)}`;
  return `${gigabytes(machine.disk.free)} free`;
}

/** In place of the button's name: the numbers, and what uses the most. */
export function UsageHover() {
  const { usage, last, levels } = useLevels();
  if (!usage || !last) return null;
  // A line for each GPU, where the bars only have room for the busiest.
  const lines = levels.flatMap((it) => (it.id === "gpu" && usage.machine.gpus.length > 1
    ? gpuLabels(usage.machine.gpus).map((label, n) => ({ ...it, label, share: level("gpu", last, usage.machine, n) }))
    : [it]));
  // What fills the memory may be no part of Brisa.
  const crowded = levels.some((it) => it.id === "memory" && it.full);
  const top = usage.programs.filter((it) => crowded || it.ours).sort((a, b) => (crowded ? 0 : b.cpu - a.cpu) || b.memory - a.memory).slice(0, 3);
  return (
    <span className="usage-hover rail-side" aria-hidden>
      <b>System Usage</b>
      <span className="usage-levels">
        {lines.map(({ id, label, share, full }) => (
          <span className="usage-level" key={label}>
            <span>{label}</span>
            {share ? <Meter {...share} full={full} /> : <em>No numbers</em>}
            <strong data-full={full || undefined}>{share && percent(share.all)}</strong>
            <em>{detail(id, usage, share)}</em>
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

/** Tells which project is shown and where its panels are, also while the header has no numbers. */
export function useUsageOf(root: string, dock: React.RefObject<DockviewApi | null>, enabled: boolean) {
  useEffect(() => measureFor(root), [root]);
  useEffect(() => (enabled ? watchWaits(dock) : undefined), [dock, enabled]);
}

/** Always in the header, while `usage.header` is on. A narrow window keeps only the bars. */
export function UsageHeader({ dock }: { dock: React.RefObject<DockviewApi | null> }) {
  const { levels } = useLevels();
  const [menu, setMenu] = useState<MenuAt>();
  const told = levels.filter((it) => it.share);
  if (!told.length) return null;
  const text = told.map((it) => `${it.label} ${percent(it.share!.all)}`).join(", ");
  return (
    <>
      <button
        className="usage-header"
        title={`System Usage: ${text}`}
        aria-label={`System Usage: ${text}`}
        onClick={() => dock.current && showUsage(dock.current)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
              { label: "Hide from the Header", run: () => update("usage.header", false) },
              { label: "System Usage Settings…", run: () => showSettings("usage") },
            ],
          });
        }}
      >
        {told.map(({ id, label, share, full }) => (
          <span key={id} data-full={full || undefined}>
            <em>{id === "memory" ? "RAM" : label}</em>
            <Meter {...share!} full={full} />
            <b>{percent(share!.all)}</b>
          </span>
        ))}
      </button>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </>
  );
}
