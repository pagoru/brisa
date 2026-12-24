/** What the computer uses, as the app reports it, and how it is written. */
import { runTitle } from "../runState";
import { size } from "../settings/storage";

/** `ours` is Brisa with everything it started: tasks, terminals, language servers and the preview's browser. Absent when the system
 * does not tell it apart. */
export type Share = { ours?: number; all: number };
export type Sample = {
  at: number;
  /** Percent of the whole processor. */
  cpu: Share;
  /** Percent, in the order of the machine's GPUs. `null` for one that does not tell. */
  gpus: (Share | null)[];
  /** Bytes. */
  memory: Share;
  /** Bytes read and written each second. */
  disk: Share;
};
/** `memory` is in bytes: its own, or what an integrated one uses of the computer's. */
export type Gpu = { name: string; integrated: boolean; memory?: { used: number; size?: number } };
export type Machine = {
  cpu: string;
  cores: number;
  /** That of the desktop first. */
  gpus: Gpu[];
  memory: number;
  /** The disk that holds the project. */
  disk: { name: string; size: number; free: number };
};
/** As the app tells it. What `name` and `detail` are depends on the kind: see `programs.rs`. */
export type Found = {
  kind: "window" | "windows" | "terminal" | "server" | "types" | "preview" | "program" | "system" | "rest";
  name: string;
  detail: string;
  ours: boolean;
  /** Its processes, or for `rest` its programs. */
  count: number;
  cpu: number;
  /** Percent of each GPU, `null` for one that does not tell. */
  gpus: (number | null)[];
  memory: number;
  disk: number;
};
export type Program = {
  id: string;
  name: string;
  detail: string;
  ours: boolean;
  /** The task it belongs to, by the id of its run. */
  run?: string;
  cpu: number;
  /** Of the GPU it uses the most. */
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

/** Each GPU by what sets it apart from the others. */
export function gpuLabels(gpus: Gpu[]): string[] {
  if (gpus.length < 2) return gpus.map(() => "GPU");
  const base = (gpu: Gpu) => (gpu.integrated ? "Integrated GPU" : "GPU");
  return gpus.map((gpu, n) => {
    const alike = gpus.filter((it) => base(it) === base(gpu)).length;
    return alike < 2 ? base(gpu) : `${base(gpu)} ${gpus.slice(0, n + 1).filter((it) => base(it) === base(gpu)).length}`;
  });
}

const busiest = (gpus: Sample["gpus"]) => gpus.reduce<Share | undefined>((most, it) => (it && (!most || it.all > most.all) ? it : most), undefined);

/** How full a meter is, in percent. Of several GPUs, the busiest, unless `gpu` says which. The disk's meter is its space, which Brisa has no share of. */
export function level(kind: Kind, sample: Sample, machine: Machine, gpu?: number): Share | undefined {
  if (kind === "disk") return machine.disk.size === 0 ? undefined : { ours: 0, all: (1 - machine.disk.free / machine.disk.size) * 100 };
  if (kind === "memory") return { ours: ((sample.memory.ours ?? 0) / machine.memory) * 100, all: (sample.memory.all / machine.memory) * 100 };
  if (kind === "gpu") return gpu === undefined ? busiest(sample.gpus) : sample.gpus[gpu] ?? undefined;
  return sample.cpu;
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
  const mean = (list: Share[]) => ({
    ours: list[0].ours === undefined ? undefined : list.reduce((sum, it) => sum + (it.ours ?? 0), 0) / list.length,
    all: list.reduce((sum, it) => sum + it.all, 0) / list.length,
  });
  return [...groups.values()].map((list) => ({
    at: list[list.length - 1].at,
    cpu: mean(list.map((it) => it.cpu)),
    gpus: list[list.length - 1].gpus.map((_, n) => {
      const told = list.flatMap((it) => it.gpus[n] ?? []);
      return told.length ? mean(told) : null;
    }),
    memory: mean(list.map((it) => it.memory)),
    disk: mean(list.map((it) => it.disk)),
  }));
}

/** Parts without a pause longer than `pause` ms, such as while the computer slept: nothing is known of that time. */
export function unbroken(samples: Sample[], pause: number): Sample[][] {
  const parts: Sample[][] = [];
  samples.forEach((it, n) => {
    if (n && it.at - samples[n - 1].at <= pause) parts[parts.length - 1].push(it);
    else parts.push([it]);
  });
  return parts;
}

type Run = { id: string; root: string; task: { name: string; command: string; cwd: string } };

const processes = (count: number) => (count > 1 ? `${count} processes` : "");

/** How a program is called for the user. `root` is the shown project; the names of others are added. */
function described({ kind, name, detail, count }: Found, root: string, run?: Run): [name: string, detail: string] {
  const from = (project: string, about: string) => (project === root ? about : `${about}, ${project.split(/[\\/]/).pop()}`);
  switch (kind) {
    case "window": return ["Brisa", "This window and its tools"];
    case "windows": return ["Brisa, other windows", "With their tasks and terminals"];
    case "terminal": return run ? [runTitle(run.root, run.task), from(run.root, run.task.command)] : [detail || "Terminal", processes(count)];
    case "server": return [name, from(detail, "Language server")];
    case "types": return ["TypeScript", from(detail, "Checks and completes code")];
    case "preview": return ["Chrome", "Runs the preview"];
    case "program": return [name, processes(count)];
    case "system": return ["System", processes(count)];
    case "rest": return [`${count} more programs`, ""];
  }
}

/** The programs with names, and the task of each terminal that runs one. */
export function named(found: Found[], root: string, runOfTerminal: (terminal: string) => Run | undefined): Program[] {
  const seen = new Map<string, number>();
  return found.map((it) => {
    const run = it.kind === "terminal" ? runOfTerminal(it.name) : undefined;
    const [name, detail] = described(it, root, run);
    // Two program files may have the same name.
    const key = `${it.kind} ${it.name} ${it.detail}`;
    const times = seen.get(key) ?? 0;
    seen.set(key, times + 1);
    const gpus = it.gpus.filter((it) => it !== null);
    const gpu = gpus.length ? Math.max(...gpus) : undefined;
    return { id: `${key} ${times}`, name, detail, ours: it.ours, run: run?.id, cpu: it.cpu, gpu, memory: it.memory, disk: it.disk };
  });
}

/** The next of 1, 2 or 5 with zeros, for the top of a scale. */
export function roundUp(value: number) {
  const base = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].find((it) => it * base >= value)! * base;
}
