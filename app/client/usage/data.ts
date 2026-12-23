/** What the computer uses, as the app reports it, and how it is written. */
import { size } from "../settings/storage";

/** `ours` is Brisa with everything it started: tasks, terminals, language servers and the preview's browser. */
export type Share = { ours: number; all: number };
export type Sample = {
  at: number;
  /** Percent of the whole processor. */
  cpu: Share;
  /** Percent. Absent when the GPU does not tell. */
  gpu?: Share;
  /** Bytes. */
  memory: Share;
  /** Bytes read and written each second. */
  disk: Share;
};
export type Machine = {
  cpu: string;
  cores: number;
  gpu: string;
  /** Bytes, by the GPU's own count. */
  gpuMemory?: { used: number; size: number };
  memory: number;
  /** The disk that holds the project. */
  disk: { name: string; size: number; free: number };
};
export type Program = {
  id: string;
  name: string;
  detail: string;
  ours: boolean;
  /** The task it belongs to, by the id of its run. */
  run?: string;
  cpu: number;
  gpu?: number;
  memory: number;
  disk: number;
};
export type Kind = "cpu" | "gpu" | "memory" | "disk";
export const kinds: { id: Kind; label: string }[] = [
  { id: "cpu", label: "CPU" },
  { id: "gpu", label: "GPU" },
  { id: "memory", label: "Memory" },
  { id: "disk", label: "Disk" },
];

export const percent = (value: number) => `${value > 0 && value < 1 ? "<1" : Math.round(value)}%`;
export const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 99.5e9 ? 1 : 0)} GB`;
export const speed = (bytes: number) => (bytes < 1000 ? "0 KB/s" : `${size(bytes)}/s`);

/** How full a meter is, in percent. The disk's meter is its space, which Brisa has no share of. */
export function level(kind: Kind, sample: Sample, machine: Machine): Share | undefined {
  if (kind === "disk") return { ours: 0, all: (1 - machine.disk.free / machine.disk.size) * 100 };
  if (kind === "memory") return { ours: (sample.memory.ours / machine.memory) * 100, all: (sample.memory.all / machine.memory) * 100 };
  return sample[kind];
}

/** The processor and the GPU may work at full speed; only running out of room is a problem. */
export const isFull = (kind: Kind, all: number, limit: number) => (kind === "memory" || kind === "disk") && all >= limit;

/** The samples of the last `range` ms as at most `points` averages, so that a long time draws as fast as a short one. */
export function averaged(samples: Sample[], now: number, range: number, points: number): Sample[] {
  const step = range / points;
  const groups = new Map<number, Sample[]>();
  for (const sample of samples) {
    if (sample.at < now - range - step) continue;
    const slot = Math.floor(sample.at / step);
    const group = groups.get(slot);
    if (group) group.push(sample);
    else groups.set(slot, [sample]);
  }
  const mean = (list: Sample[], kind: Kind) => ({
    ours: list.reduce((sum, it) => sum + (it[kind]?.ours ?? 0), 0) / list.length,
    all: list.reduce((sum, it) => sum + (it[kind]?.all ?? 0), 0) / list.length,
  });
  return [...groups.values()].map((list) => ({
    at: list[list.length - 1].at,
    cpu: mean(list, "cpu"),
    gpu: list[0].gpu && mean(list, "gpu"),
    memory: mean(list, "memory"),
    disk: mean(list, "disk"),
  }));
}

/** The next of 1, 2 or 5 with zeros, for the top of a scale. */
export function roundUp(value: number) {
  const base = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].find((it) => it * base >= value)! * base;
}
