/**
 * Runs settings sync: pulls on startup and on focus, pushes after changes, and keeps the status
 * and conflict notes shown in Settings > Sync. See docs/sync/.
 */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { readSettings, syncApply, syncConfigRead, syncConfigWrite, syncFetch } from "../backend";
import type { Problem } from "../settings/parse";
import { startTask } from "../background";
import { isOn, onPlugin } from "../plugins/store";
import { whenQuiet } from "../typing";
import { merge, type Conflict } from "./merge";
import { mergeProjects } from "./projects";
import { mergeSchemes } from "../schemes/merge";
import { mergeS3 } from "./s3";
import { mergeViews, type ViewConflict } from "./views";

export type Status =
  | { kind: "idle" }
  | { kind: "syncing" }
  | { kind: "ok"; at: number }
  | { kind: "offline"; message: string }
  /** `keepMine` offers to overwrite the repository with this computer's settings. */
  | { kind: "attention"; message: string; problems?: Problem[]; keepMine?: boolean };

export type Sync = {
  enabled: boolean;
  repository: string;
  status: Status;
  conflicts: Conflict[];
  /** Views changed on two computers, shown in Settings > Views. */
  viewConflicts: ViewConflict[];
  /** When the views last synced, for Settings > Views. */
  viewsAt?: number;
};

/** The choice in Settings > Sync. It rests while the plugin is off. */
let chosen = false;

const CONFLICTS = "brisa.sync.conflicts";
const VIEW_CONFLICTS = "brisa.sync.viewConflicts";
const PUSH_AFTER = 10_000;
const PULL_EVERY = 5 * 60_000;
const OFFLINE = /resolve host|Network is unreachable|Network is down|timed out|did not answer|Failed to connect/i;

function stored(): Conflict[] {
  try {
    return JSON.parse(localStorage.getItem(CONFLICTS) ?? "[]");
  } catch {
    return [];
  }
}

function storedViews(): ViewConflict[] {
  try {
    return JSON.parse(localStorage.getItem(VIEW_CONFLICTS) ?? "[]");
  } catch {
    return [];
  }
}

let state: Sync = { enabled: false, repository: "", status: { kind: "idle" }, conflicts: stored(), viewConflicts: storedViews() };
const listeners = new Set<() => void>();

function set(next: Partial<Sync>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

const snapshot = () => state;
export const getSync = () => state;
export const useSync = () =>
  useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), snapshot);

function setConflicts(conflicts: Conflict[]) {
  localStorage.setItem(CONFLICTS, JSON.stringify(conflicts));
  set({ conflicts });
}

export const dismiss = (key: string) => setConflicts(state.conflicts.filter((c) => c.key !== key));

function setViewConflicts(viewConflicts: ViewConflict[]) {
  localStorage.setItem(VIEW_CONFLICTS, JSON.stringify(viewConflicts));
  set({ viewConflicts });
}

export const dismissView = (id: string) => setViewConflicts(state.viewConflicts.filter((c) => c.id !== id));

/** settings.json as it was after the last successful sync. */
let synced: string | null | undefined;
let lastRun = 0;
let running: Promise<void> | undefined;
let again = false;
let timer = 0;

async function cycle(keepMine: boolean): Promise<Status> {
  // Retries when either side changes while merging.
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await syncFetch(state.repository);
    let text: string | null;
    if (keepMine) {
      text = found.local ?? "{}\n";
    } else {
      const result = merge(found);
      if (result.kind === "broken") {
        return { kind: "attention", message: "settings.json is not valid JSON. Sync waits until it is fixed." };
      }
      if (result.kind === "invalid") {
        const message = "The settings in the repository have problems, so nothing was applied.";
        return { kind: "attention", message, problems: result.problems, keepMine: true };
      }
      // Noted before applying, so that a failed push does not lose them.
      if (result.conflicts.length > 0) {
        const keys = new Set(result.conflicts.map((c) => c.key));
        setConflicts([...state.conflicts.filter((c) => !keys.has(c.key)), ...result.conflicts]);
      }
      text = result.text;
    }
    if (text === null || (await syncApply(found.local, text, found.head))) {
      synced = text;
      return { kind: "ok", at: Date.now() };
    }
  }
  return { kind: "attention", message: "The settings kept changing. Try again." };
}

const LIST = "projects.json";

/** The shared project list, which travels in the same repository (docs/sync/projects.md). */
async function projectsCycle(): Promise<Status> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await syncFetch(state.repository, LIST);
    const result = mergeProjects(found);
    if (result.kind === "broken") {
      return { kind: "attention", message: "projects.json is not a valid JSON object. Sync of the project list waits." };
    }
    if (result.text === null || (await syncApply(found.local, result.text, found.head, LIST))) {
      window.dispatchEvent(new Event("brisa:projects-synced"));
      return { kind: "ok", at: Date.now() };
    }
  }
  return { kind: "attention", message: "The project list kept changing. Try again." };
}

const SCHEMES = "schemes.json";

/** The color schemes people write, which the core hands over as one text. */
async function schemesCycle(): Promise<Status> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await syncFetch(state.repository, SCHEMES);
    const result = mergeSchemes(found);
    if (result.kind === "broken") {
      return { kind: "attention", message: "schemes.json in the repository is not a valid JSON object. Sync of the color schemes waits." };
    }
    if (result.text === null || (await syncApply(found.local, result.text, found.head, SCHEMES))) return { kind: "ok", at: Date.now() };
  }
  return { kind: "attention", message: "The color schemes kept changing. Try again." };
}

const VIEWS = "views-synced.json";

/** The global views the user chose to sync (docs/views.md). */
async function viewsCycle(): Promise<Status> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await syncFetch(state.repository, VIEWS);
    const result = mergeViews(found);
    if (result.kind === "broken") {
      return { kind: "attention", message: "views-synced.json is not a valid JSON object. Sync of the views waits." };
    }
    // Noted before applying, so that a failed push does not lose them.
    if (result.conflicts.length > 0) {
      const ids = new Set(result.conflicts.map((c) => c.id));
      setViewConflicts([...state.viewConflicts.filter((c) => !ids.has(c.id)), ...result.conflicts]);
    }
    if (result.text === null || (await syncApply(found.local, result.text, found.head, VIEWS))) {
      if (result.text !== found.local) window.dispatchEvent(new Event("brisa:views"));
      set({ viewsAt: Date.now() });
      return { kind: "ok", at: Date.now() };
    }
  }
  return { kind: "attention", message: "The views kept changing. Try again." };
}

const S3 = "s3.json";

/** The S3 connections of every project (docs/s3-connections.md). */
async function s3Cycle(): Promise<Status> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await syncFetch(state.repository, S3);
    const result = mergeS3(found);
    if (result.kind === "broken") {
      return { kind: "attention", message: "s3.json is not a valid JSON object. Sync of the S3 connections waits." };
    }
    if (result.text === null || (await syncApply(found.local, result.text, found.head, S3))) {
      if (result.text !== found.local) window.dispatchEvent(new Event("brisa:s3-synced"));
      return { kind: "ok", at: Date.now() };
    }
  }
  return { kind: "attention", message: "The S3 connections kept changing. Try again." };
}

/** Pulls, merges and pushes. Calls made while one runs are answered by one more run. */
export function syncNow(keepMine = false): Promise<void> {
  if (!state.enabled) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  clearTimeout(timer);
  lastRun = Date.now();
  set({ status: { kind: "syncing" } });
  const report = startTask("Syncing settings", { key: "sync", quiet: true, retry: () => void syncNow() });
  running = cycle(keepMine)
    .then((status) => (status.kind === "ok" ? projectsCycle() : status))
    .then((status) => (status.kind === "ok" ? schemesCycle() : status))
    .then((status) => (status.kind === "ok" ? viewsCycle() : status))
    .then((status) => (status.kind === "ok" ? s3Cycle() : status))
    .catch((e): Status => {
      const message = String(e);
      return { kind: OFFLINE.test(message) ? "offline" : "attention", message };
    })
    .then((status) => {
      running = undefined;
      if (status.kind === "attention") report.fail(status.message);
      else report.done();
      set({ status: state.enabled ? status : { kind: "idle" } });
      if (again) {
        again = false;
        return syncNow();
      }
    });
  return running;
}

/** Turns sync on or off for a repository. Files stay where they are either way. */
export async function configure(enabled: boolean, repository: string) {
  await syncConfigWrite(JSON.stringify({ enabled, repository }, null, 2) + "\n");
  if (repository !== state.repository) {
    setConflicts([]);
    setViewConflicts([]);
  }
  synced = undefined;
  chosen = enabled;
  set({ enabled, repository, status: { kind: "idle" } });
  await syncNow();
}

async function changed() {
  if (!state.enabled) return;
  const { user } = await readSettings();
  if (user.text === synced) return;
  schedule();
}

function schedule() {
  if (!state.enabled) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => whenQuiet("sync", () => void syncNow()), PUSH_AFTER);
}

/** Runs once at startup, in the background. */
export async function loadSync() {
  const source = await syncConfigRead();
  const config = source ? JSON.parse(source) : {};
  chosen = config.enabled === true;
  onPlugin("sync", (on) => {
    set({ enabled: chosen && on, status: { kind: "idle" } });
    void syncNow();
  });
  set({ enabled: chosen && isOn("sync"), repository: String(config.repository ?? "") });
  await listen("settings-changed", () => void changed().catch(console.error));
  // Also after a sync wrote some; the run that follows then finds nothing to do.
  await listen("schemes-changed", schedule);
  window.addEventListener("brisa:s3-saved", schedule);
  window.addEventListener("focus", () => {
    if (Date.now() - lastRun > PULL_EVERY) void syncNow();
  });
  // Another window may have added or dismissed notes.
  window.addEventListener("storage", (e) => {
    if (e.key === CONFLICTS) set({ conflicts: stored() });
    if (e.key === VIEW_CONFLICTS) set({ viewConflicts: storedViews() });
  });
  await syncNow();
}
