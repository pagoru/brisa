/**
 * The tasks that were started, each with its process and console. Both live here and not in a card, so
 * closing a task's tab leaves it running, and opening it again shows all it printed. See docs/running-tasks.md.
 */
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { DockviewApi } from "dockview-react";
import { useMemo, useSyncExternalStore } from "react";
import { killPty, prepareToolchain, ptyExitCode, readyPty, resizePty, spawnPty, writePty } from "./backend";
import { preferences } from "./cards/terminalLook";
import { handle } from "./cards/terminalOutput";
import type { Task } from "./findTasks";
import { watchJobs } from "./jobs";
import { placed } from "./php/container";
import { allowed } from "./plugins/store";
import { watchOutput } from "./preview/servers";
import { addCard, besideFiles, bring, byComponent, rootOf } from "./project";
import { endState, type RunState, runId, runTitle } from "./runState";
import { settleEditors } from "./temp";
import { lastTarget } from "./typing";

export type RunTask = Pick<Task, "name" | "command" | "cwd">;
export type TaskRun = {
  /** Also the id of its card. */
  readonly id: string;
  readonly root: string;
  readonly task: RunTask;
  readonly state: RunState;
  readonly started: number;
  readonly ended?: number;
  /** The exit code of one that failed. */
  readonly code?: number;
  /** Its failure was seen in the list. */
  readonly seen: boolean;
  /** Taken off the list. Its console stays while its tab is open. */
  readonly cleared: boolean;
  readonly console: Console;
};
export type Console = { term: Terminal; fit: FitAddon; host: HTMLDivElement };

type Live = { -readonly [K in keyof TaskRun]: TaskRun[K] } & {
  /** The process, once it started. */
  pty?: string;
  /** Counts the starts, so that what comes late from an earlier one is dropped. */
  turn: number;
  /** Start again once it has stopped. */
  again: boolean;
  /** When Ctrl+C was last pressed. */
  interrupted: number;
  unwatch: () => void;
};

const runs = new Map<string, Live>();
let snapshot: readonly TaskRun[] = [];
const listeners = new Set<() => void>();

function publish() {
  snapshot = [...runs.values()].map((run) => ({ ...run }));
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** For plugins, which follow them without a component. */
export const onRuns = subscribe;
export const currentRuns = () => snapshot;

/** The project's runs, oldest task first. */
export function useRuns(root: string) {
  const all = useSyncExternalStore(subscribe, () => snapshot);
  return useMemo(() => all.filter((run) => run.root === root), [all, root]);
}
/** The run whose process is in this terminal. */
export const runOfTerminal = (pty: string): TaskRun | undefined => [...runs.values()].find((run) => run.pty === pty);
export const isLive = (run?: Pick<TaskRun, "state">) => run?.state === "running" || run?.state === "stopping";
export const runOf = (list: readonly TaskRun[], root: string, task: RunTask) => list.find((run) => run.id === runId(root, task));

const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;
const SHOW_CURSOR = "\x1b[?25h";
const LEAVE_SCREEN = "\x1b[?1049l";
/** Undoes what a program that was cut off may have left on: mouse reports, bracketed paste, colors. */
const RESET = "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[0m";
const HIDE_CURSOR = "\x1b[?25l";

function create(root: string, task: RunTask): Live {
  const host = document.createElement("div");
  host.className = "fill terminal";
  const term = new Terminal({ ...preferences(), macOptionIsMeta: false });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  const run: Live = {
    id: runId(root, task), root, task, state: "running", started: 0, seen: false, cleared: false,
    console: { term, fit, host }, turn: 0, again: false, interrupted: 0, unwatch: () => {},
  };
  term.onData((data) => {
    if (!run.pty) return;
    if (data === "\x03") run.interrupted = Date.now();
    void writePty(run.pty, data);
  });
  term.onResize(({ cols, rows }) => run.pty && void resizePty(run.pty, cols, rows));
  runs.set(run.id, run);
  return run;
}

function start(run: Live) {
  const { term, host } = run.console;
  const { root, task } = run;
  const turn = ++run.turn;
  const current = () => run.turn === turn;
  term.write(`${run.started ? "\r\n" : ""}${SHOW_CURSOR}${dim(`$ ${task.command}`)}\r\n`);
  term.options.disableStdin = false;
  Object.assign(run, { state: "running", started: Date.now(), ended: undefined, code: undefined, seen: false, cleared: false, again: false, interrupted: 0 });
  publish();

  const note = (text: string) => current() && term.write(`${dim(text)}\r\n`);
  void (async () => {
    // Pinned versions are downloaded first. The task starts even if that fails: its command then says why.
    const tools = await prepareToolchain(task.cwd, note).catch((e) => (note(String(e)), []));
    tools.forEach((tool) => tool.error && note(tool.error));
    await settleEditors(root);
    const command = await placed(root, task.cwd, task.command);
    if (!current()) return;
    const pty = crypto.randomUUID();
    const findServers = watchOutput(root, run.id);
    run.unwatch = watchJobs(pty, root, run.id);
    run.pty = pty;
    await spawnPty(pty, task.cwd, term.cols, term.rows, (data) => {
      if (!current()) return;
      if (!data.length) return void ptyExitCode(pty).catch(() => null).then((code) => current() && end(run, code ?? 0));
      handle(() => void readyPty(pty), (done) => {
        findServers(data);
        term.write(data, done);
      }, () => host.contains(lastTarget() as Node | null));
    }, command);
    // Stopped while it was starting.
    if (!current()) void killPty(pty);
  })().catch((e) => {
    if (!current()) return;
    note(String(e));
    end(run, 1);
  });
}

/** The process is gone. */
function end(run: Live, code: number) {
  const { term } = run.console;
  run.turn++;
  if (run.pty) void killPty(run.pty);
  run.pty = undefined;
  run.unwatch();
  run.unwatch = () => {};
  const state = endState(code, run.state === "stopping", Date.now() - run.interrupted);
  Object.assign(run, { state, code: state === "failed" ? code : undefined, ended: Date.now() });
  const said = state === "stopped" ? "[stopped]" : state === "failed" ? `[exited with ${code}]` : "[finished]";
  // On a line of its own, also after a program that ended in the middle of one.
  term.write(RESET, () => {
    if (term.buffer.active.type === "alternate") term.write(LEAVE_SCREEN);
    term.write("", () => {
      term.write(`${term.buffer.active.cursorX ? "\r\n" : ""}${dim(said)}\r\n${HIDE_CURSOR}`);
      if (run.again && runs.get(run.id) === run) start(run);
    });
  });
  term.options.disableStdin = true;
  publish();
}

/** Presses Ctrl+C, and gives it the time it takes. Asked again while it stops, it ends at once. */
export function stopRun(id: string) {
  const run = runs.get(id);
  if (!run || !isLive(run)) return;
  // Still downloading versions: there is nothing to ask.
  if (!run.pty) return (run.state = "stopping"), end(run, 0);
  if (run.state === "stopping") return (run.again = false), force(run);
  run.state = "stopping";
  void writePty(run.pty, "\x03");
  publish();
}

function force(run: Live) {
  const { pty, turn } = run;
  void killPty(pty!).catch(() => {}).then(() => run.turn === turn && end(run, 0));
}

/** Runs a task again in the same console. One that runs is stopped first. */
export function rerun(id: string) {
  const run = runs.get(id);
  if (!run) return;
  if (!isLive(run)) return start(run);
  run.again = true;
  if (run.state === "running") stopRun(id);
}

/** Brings up a task's console, in a new tab when its tab was closed. */
export function showRun(api: DockviewApi, id: string) {
  const run = runs.get(id);
  if (!run) return;
  const open = api.getPanel(id);
  if (open) return bring(api, open), open.api.setActive();
  const terminal = byComponent(api, "terminal")[0];
  addCard(api, {
    id,
    component: "terminal",
    title: runTitle(run.root, run.task),
    params: { cwd: run.task.cwd, run: id },
    position: terminal ? { referencePanel: terminal, direction: "within" } : besideFiles(api, "below"),
    initialHeight: 260,
  });
}

/** Starts a task and shows its console. One that already runs is only shown. */
export function runTask(api: DockviewApi, task: RunTask) {
  if (!allowed("terminal", () => runTask(api, task))) return;
  const root = rootOf.get(api);
  if (!root) return;
  const known = runs.get(runId(root, task));
  const run = known ?? create(root, task);
  showRun(api, run.id);
  if (!isLive(known)) start(run);
}

function drop(run: Live) {
  runs.delete(run.id);
  run.console.term.dispose();
}

/** Takes the ended tasks off the list. A console is kept while its tab is open. */
export function clearRuns(root: string, open: (id: string) => boolean) {
  for (const run of [...runs.values()]) {
    if (run.root !== root || isLive(run)) continue;
    run.cleared = true;
    if (!open(run.id)) drop(run);
  }
  publish();
}

/** The tab closed: a console that is no longer listed goes with it. */
export function leaveRun(id: string) {
  const run = runs.get(id);
  if (!run?.cleared || isLive(run)) return;
  drop(run);
  publish();
}

/** The list was opened, so its failures were seen. */
export function seeRuns(root: string) {
  const unseen = [...runs.values()].filter((run) => run.root === root && run.state === "failed" && !run.seen);
  if (!unseen.length) return;
  unseen.forEach((run) => (run.seen = true));
  publish();
}

/** The project closed: its tasks end with it. */
export function endRuns(root: string) {
  for (const run of [...runs.values()]) {
    if (run.root !== root) continue;
    run.turn++;
    if (run.pty) void killPty(run.pty);
    run.unwatch();
    drop(run);
  }
  publish();
}
