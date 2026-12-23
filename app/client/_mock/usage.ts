/** A made-up computer. The tasks that really run in the mock are the ones that count here. */
import type { Program, Sample } from "../usage/data";
import { runId } from "../runState";
export type Task = { cwd: string; command: string; name: string; from: number; to?: number };
export const tasks = new Map<string, Task>();
export const state = { mode: "normal", since: Date.now() };
const wave = (t: number, s: number, seed: number) => { const u = t / 1000 / s + seed * 7.3; return (Math.sin(u) + Math.sin(u * 2.17 + seed) * 0.6 + Math.sin(u * 5.3 + seed * 2) * 0.35 + Math.sin(u * 11.9 + seed) * 0.2) / 4.3 + 0.5; };
const spike = (t: number, every: number, long: number, seed: number) => { const u = ((t / 1000 + seed) % every) / long; return u < 1 ? Math.sin(Math.PI * u) ** 0.5 : 0; };
type P = Omit<Program, "ours">;
const G = 1e9, M = 1e6, ROOT = "/home/dev/my-shop";
const taskUse = (k: Task, t: number): P[] => {
  const id = k.cwd + k.name, age = (t - k.from) / 1000, sub = k.cwd === ROOT ? "my-shop" : "admin";
  const base = { id, name: k.cwd === ROOT ? k.name : `${k.name} (admin)`, run: runId(ROOT, k), detail: `Task of ${sub}: ${k.command}` };
  if (k.name === "build") return [{ ...base, cpu: 58 + 14 * wave(t, 2, 4), memory: Math.min(2.3, 0.3 + age * 0.4) * G, disk: (30 + 90 * wave(t, 1.5, 6)) * M, gpu: 0 }];
  if (k.name === "test") return [{ ...base, cpu: 24 + 12 * wave(t, 2, 8), memory: 0.62 * G, disk: 6 * M, gpu: 0 }];
  if (k.name === "check") return [{ ...base, cpu: 14, memory: 0.4 * G, disk: 2 * M, gpu: 0 }];
  return [{ ...base, cpu: k.name === "worker" ? 2.2 + 3 * wave(t, 4, 9) : 1.4 + 4 * spike(t, 23, 4, k.cwd.length), memory: (k.name === "worker" ? 0.21 : 0.34) * G, disk: spike(t, 23, 3, k.cwd.length) * 4 * M, gpu: 0 }];
};
function at(t: number): { sample: Sample; programs: Program[] } {
  const old = (from: number, to: number) => state.since - from * 60_000 <= t && t < state.since - to * 60_000;
  const list = [...tasks.values()].filter((k) => k.from <= t && (!k.to || t < k.to));
  // Before the mock was opened: the same tasks, and two builds.
  if (t < state.since) {
    if (old(34, 0)) list.push({ cwd: ROOT, command: "deno task dev", name: "dev", from: state.since - 34 * 60_000 }, { cwd: ROOT + "/admin", command: "npm run dev", name: "dev", from: 0 });
    for (const m of [47, 21, 4.2]) if (old(m, m - 0.8)) list.push({ cwd: ROOT + "/admin", command: "npm run build", name: "build", from: state.since - m * 60_000 });
  }
  const typing = spike(t, 41, 14, 3), page = wave(t, 9, 2);
  const ours: P[] = [
    { id: "brisa", name: "Brisa", detail: "This window and 1 other", cpu: 1.1 + 3 * typing, gpu: 2 + 5 * typing, memory: (0.41 + 0.03 * wave(t, 300, 1)) * G, disk: typing * 0.4 * M },
    { id: "ts", name: "TypeScript", detail: "Checks the code of my-shop", cpu: 0.4 + 9 * typing, gpu: 0, memory: (0.72 + 0.18 * wave(t, 600, 5)) * G, disk: 0 },
    { id: "web", name: "Web Preview", detail: "Chrome, http://localhost:8000", cpu: 1.6 + 3 * page, gpu: 5 + 9 * page, memory: (0.48 + 0.05 * wave(t, 200, 6)) * G, disk: 0 },
    { id: "rust", name: "rust-analyzer", detail: "Language server of tools/import", cpu: 0.2, gpu: 0, memory: 1.12 * G, disk: 0 },
    { id: "term", name: "Terminal", detail: "bash", cpu: 0, gpu: 0, memory: 0.012 * G, disk: 0 },
    ...list.flatMap((k) => taskUse(k, t)),
  ];
  const grow = state.mode === "full" ? Math.max(0, Math.min(1, (t - state.since + 7 * 60_000) / (6 * 60_000))) : 0;
  const others: P[] = [
    { id: "ff", name: "Firefox", detail: "23 tabs", cpu: 3 + 7 * wave(t, 12, 3), gpu: 4 + 8 * wave(t, 14, 7), memory: (4.3 + 0.4 * wave(t, 900, 2)) * G, disk: 0.3 * M * wave(t, 6, 3) },
    { id: "gnome", name: "gnome-shell", detail: "The desktop", cpu: 1 + 2 * wave(t, 7, 4), gpu: 3 + 3 * wave(t, 8, 1), memory: 0.52 * G, disk: 0 },
    { id: "spot", name: "Spotify", detail: "", cpu: 0.8, gpu: 0.4, memory: 0.61 * G, disk: 0.1 * M },
    { id: "slack", name: "Slack", detail: "", cpu: 0.5 + 2 * spike(t, 57, 4, 9), gpu: 0.3, memory: 0.94 * G, disk: 0 },
    { id: "pg", name: "postgres", detail: "6 processes", cpu: 0.3, gpu: 0, memory: 0.27 * G, disk: 0.9 * M * spike(t, 30, 3, 5) },
    { id: "img", name: "GIMP", detail: grow ? "banner-print.xcf" : "", cpu: grow ? 6 + 5 * wave(t, 5, 2) : 0.1, gpu: 0.2, memory: (0.7 + 14.9 * grow) * G, disk: grow ? 14 * M * wave(t, 4, 1) : 0 },
    { id: "sys", name: "System", detail: "214 more processes", cpu: 1.2 + wave(t, 5, 5), gpu: 0, memory: 3.1 * G, disk: 0.6 * M * wave(t, 3, 8) },
  ];
  const nogpu = state.mode === "nogpu";
  const tidy = (p: P, ours: boolean): Program => ({ ...p, ours, gpu: nogpu ? undefined : p.gpu });
  const sum = (l: P[], k: "cpu" | "gpu" | "memory" | "disk") => l.reduce((s, p) => s + (p[k] ?? 0), 0);
  const share = (k: "cpu" | "gpu" | "memory" | "disk", top = Infinity) => { const o = sum(ours, k); return { ours: Math.min(o, top), all: Math.min(top, o + sum(others, k)) }; };
  return { sample: { at: t, cpu: share("cpu", 100), gpu: nogpu ? undefined : share("gpu", 100), memory: share("memory"), disk: share("disk") }, programs: [...ours.map((p) => tidy(p, true)), ...others.map((p) => tidy(p, false))] };
}
export function read(since: number) {
  const now = Date.now(), samples: Sample[] = [];
  for (let t = since ? now : now - 3_600_000; t < now; t += 2000) samples.push(at(t).sample);
  const last = at(now); samples.push(last.sample);
  return { samples, programs: last.programs, machine: { cpu: "AMD Ryzen 7 7840U", cores: 16, memory: 32 * G, gpu: state.mode === "nogpu" ? "Intel UHD Graphics 620" : "AMD Radeon 780M", gpuMemory: state.mode === "nogpu" ? undefined : { used: 1.7 * G, size: 4 * G }, disk: { name: "nvme0n1, /home", size: 512 * G, free: (state.mode === "full" ? 31.4 : 143.6) * G } } };
}
