/** Uploads and downloads. They go on while the panel is closed, and show in Background Tasks too. */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { startTask, type Handle } from "@brisa/parts/background";
import { failure, said } from "@brisa/parts/database/format";
import { cancel, type Place } from "./api";
import { changed } from "./use";

export type Transfer = { job: string; label: string; at: Place; files: number; doneFiles: number; bytes: number; total: number; now: string; state: "running" | "done" | "failed" | "cancelled"; error?: string };
type Event = { job: string; doneFiles: number; bytes: number; now: string; state: Transfer["state"]; error?: string };

let all: readonly Transfer[] = [], turn = 0, heard = false;
const tasks = new Map<string, Handle>();
const listeners = new Set<() => void>();
const set = (next: readonly Transfer[]) => { all = next; listeners.forEach((l) => l()); };

export const useTransfers = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => all);
export const dismiss = (job: string) => set(all.filter((t) => t.job !== job));
export const stop = (job: string) => void cancel(job);

/** Starts one. `run` gets its name, and the app reports about it with that. */
export function transfer(label: string, at: Place, files: number, total: number, run: (job: string) => Promise<void>) {
  if (!heard) {
    heard = true;
    void listen<Event>("s3-transfer", ({ payload }) => hear(payload));
  }
  const job = `s3-${Date.now()}-${++turn}`;
  tasks.set(job, startTask(label, { cancel: () => stop(job) }));
  set([...all.filter((t) => t.state === "running"), { job, label, at, files, total, doneFiles: 0, bytes: 0, now: "", state: "running" }]);
  run(job).catch((e) => hear({ job, doneFiles: 0, bytes: 0, now: "", state: "failed", error: said(failure(e)) }));
}

function hear(e: Event) {
  const old = all.find((t) => t.job === e.job), task = tasks.get(e.job);
  if (!old) return;
  set(all.map((t) => (t.job === e.job ? { ...t, ...e } : t)));
  task?.update({ detail: e.now, done: e.bytes, total: old.total });
  if (e.state === "running") return;
  changed(old.at.id);
  if (e.state === "failed") task?.fail(e.error ?? "It failed.");
  else task?.done();
  tasks.delete(e.job);
  if (e.state === "done") setTimeout(() => dismiss(e.job), 4000);
}
