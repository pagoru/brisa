import { findManifests } from "../../../backend";
import { findTasks } from "../../../findTasks";
import { newTerminal } from "../../../project";
import { runId } from "../../../runState";
import { currentRuns, isLive, onRuns, rerun, runTask, stopRun, type RunTask, type TaskRun } from "../../../runs";
import type { Child, Off, Output, Process, Run, Task, Tasks, TerminalRef, Terminals } from "../../api/brisa";
import { allFiles, findProgram, runProgram, startProgram, stopProgram, writeProgram, type Program } from "../core";
import { message } from "../../../dialog";
import { asked, asProblem, problem } from "../errors";
import { matchesGlob } from "../glob";
import { through } from "../hooks";
import { guarded, owned, reportError, taskSources, terminalLinks } from "../registry";
import { onTerminals, terminalsOf, type Shell } from "../terminals";
import { isWhole, plainPath, programIn } from "../may";
import { windowOf, type Context } from "./context";
import { readFile } from "../../../backend";
import { shortOf } from "../editor";

export function createProcess({ run, need }: Context): Process {
  const { root } = run;
  const programOf = (program: string, args: string[], cwd = "", env: Record<string, string> = {}): Program => {
    need("run", program);
    const folder = isWhole(cwd) ? cwd : `${root}/${plainPath(cwd) ?? ""}`.replace(/\/$/, "");
    return { root, program, args, cwd: folder, env };
  };
  return {
    run: (program, args = [], options = {}) => {
      need("run", program);
      return through(root, "process.run", (program, args, options = {}) => asked(runProgram(programOf(program, args, options.cwd, options.env), options.input, options.timeout)) as Promise<Output>, program, args, options);
    },
    start: async (program, args = [], options = {}) => {
      const it = programOf(program, args, options.cwd, options.env);
      const key = crypto.randomUUID();
      const outs = new Set<(text: string) => void>(), errors = new Set<(text: string) => void>();
      /** What came before anyone listened. */
      const held = { out: "", error: "" };
      let end: (code: number) => void;
      const ended = new Promise<number>((done) => (end = done));
      const hear = (to: typeof outs, kind: "out" | "error", text: string) => {
        if (to.size) to.forEach((heard) => guarded(run, () => heard(text)));
        else held[kind] += text;
      };
      const off = owned(run, () => void stopProgram(key));
      await asked(startProgram(key, it, (event) => {
        if ("out" in event) hear(outs, "out", event.out);
        else if ("error" in event) hear(errors, "error", event.error);
        else {
          off();
          end(event.ended);
        }
      }));
      if (options.input) await writeProgram(key, options.input);
      const listen = (to: typeof outs, kind: "out" | "error") => (heard: (text: string) => void): Off => {
        to.add(heard);
        if (held[kind]) {
          guarded(run, () => heard(held[kind]));
          held[kind] = "";
        }
        return () => void to.delete(heard);
      };
      return { write: (text) => asked(writeProgram(key, text)), onOut: listen(outs, "out"), onError: listen(errors, "error"), ended, stop: off } satisfies Child;
    },
    find: async (program) => (await findProgram(root, program)) ?? undefined,
  };
}

export function createTerminals({ run, need }: Context): Terminals {
  const { root } = run;
  /** The terminals that it opened. What is in the others can be anything that the user types. */
  const mine = new Set<string>();
  const ours = (it: Shell) => void (mine.has(it.id) || need("run", "any"));
  const refOf = (it: Shell): TerminalRef => ({
    id: it.id,
    get title() { return windowOf(root).dock.getPanel(it.id)?.title ?? "Terminal"; },
    write: (text) => {
      need("run", "any");
      it.write(text);
    },
    onOut: (heard) => (ours(it), owned(run, it.onOut((text) => guarded(run, () => heard(text))))),
    ended: it.ended,
    close: () => (ours(it), windowOf(root).dock.getPanel(it.id)?.api.close()),
  });
  return {
    open: (options = {}) => {
      // A command in a terminal is a program like any other, also the one that a hook puts in its place.
      const check = (command?: string) => void (command && need("run", programIn(command)));
      check(options.command);
      return through(root, "terminal.open", async ({ title, command = "", cwd }) => {
        check(command);
        const { dock } = windowOf(root);
        const folder = cwd ? `${root}/${plainPath(cwd) ?? ""}` : root;
        const id = newTerminal(dock, title || command || cwd ? { name: title ?? "Terminal", command, cwd: folder } : undefined);
        mine.add(id);
        const shell = await new Promise<Shell>((done, fail) => {
          const late = setTimeout(() => (off(), fail(problem("failed", "The terminal did not start"))), 10_000);
          const look = () => {
            const it = terminalsOf(root).find((other) => other.id === id);
            if (it) (clearTimeout(late), off(), done(it));
          };
          const off = onTerminals(look);
          look();
        });
        return refOf(shell);
      }, options);
    },
    all: () => terminalsOf(root).map(refOf),
    onOpen: (heard) => {
      const known = new Set(terminalsOf(root).map(({ id }) => id));
      return owned(run, onTerminals(() => {
        for (const it of terminalsOf(root)) {
          if (known.has(it.id)) continue;
          known.add(it.id);
          guarded(run, () => heard(refOf(it)));
        }
      }));
    },
    link: (pattern, open) => terminalLinks.add(run, { pattern, open }),
  };
}

/** The tasks that plugins find in files of their own kind. */
export async function providedTasks(root: string): Promise<{ from: string; path: string; tasks: Task[] }[]> {
  const sources = taskSources.in(root);
  if (!sources.length) return [];
  const files = (await allFiles(root, false)).map(({ path }) => path);
  const found = await Promise.all(sources.flatMap(({ owner, it }) =>
    files.filter((path) => it.files.some((pattern) => matchesGlob(shortOf(root, path), pattern))).slice(0, 50).map(async (path) => {
      const text = await readFile(path).catch(() => "");
      return { from: it.name, path, tasks: (await guarded(owner, () => Promise.resolve(it.tasks(shortOf(root, path), text)).catch((error) => (reportError(owner, error), [])))) ?? [] };
    })
  ));
  return found.filter(({ tasks }) => tasks.length);
}

function tasksOf(root: string) {
  const taskOf = (it: { name: string; command: string; cwd: string }): Task => ({ name: it.name, command: it.command, cwd: shortOf(root, it.cwd) === root ? "" : shortOf(root, it.cwd) });
  const STATES = { running: "running", stopping: "running", done: "done", failed: "failed", stopped: "stopped" } as const;
  const runOf = (it: TaskRun, may = () => {}): Run => {
    const now = () => currentRuns().find((other) => other.id === it.id);
    return {
      task: taskOf(it.task),
      get state() { return STATES[now()?.state ?? "stopped"] ?? "done"; },
      get ended() {
        return new Promise<number>((done) => {
          const look = () => {
            const at = now();
            if (at && isLive(at)) return;
            off();
            done(at?.code ?? 0);
          };
          const off = onRuns(look);
          look();
        });
      },
      stop: () => (may(), stopRun(it.id)),
      again: () => (may(), rerun(it.id)),
    };
  };
  const mine = () => currentRuns().filter((it) => it.root === root);
  const begin = (it: RunTask, may?: () => void) => {
    runTask(windowOf(root).dock, it);
    const started = mine().find((other) => other.id === runId(root, it));
    if (!started) throw problem("failed", `${it.name} did not start`);
    return runOf(started, may);
  };
  return { taskOf, runOf, mine, begin };
}

/** Runs a task that someone started in Brisa, with the hooks around it. */
export function runHooked(root: string, it: RunTask) {
  const { taskOf, begin } = tasksOf(root), own = taskOf(it);
  through(root, "tasks.run", async (task) => begin(task === own ? it : { name: task.name, command: task.command, cwd: task.cwd ? `${root}/${task.cwd}` : root }), own)
    .catch((error) => message(asProblem(error).message, { title: it.name, kind: "warning" }));
}

export function createTasks({ run, need }: Context): Tasks {
  const { root } = run;
  const { taskOf, runOf, mine, begin } = tasksOf(root);
  const check = ({ command }: { command: string }) => need("run", programIn(command));
  const runsNow = () => mine().filter(isLive).map((it) => runOf(it, () => check(it.task)));
  return {
    list: async () => {
      const own = findTasks(root, await findManifests(root)).flatMap((group) => group.tasks);
      const provided = (await providedTasks(root)).flatMap(({ tasks }) => tasks);
      return [...own.map((it) => ({ ...taskOf(it), about: it.detail || undefined })), ...provided];
    },
    run: (task) => {
      check(task);
      return through(root, "tasks.run", async (task) => {
        check(task);
        const cwd = task.cwd ? `${root}/${plainPath(task.cwd) ?? ""}` : root;
        return begin({ name: task.name, command: task.command, cwd }, () => check(task));
      }, task);
    },
    running: runsNow,
    provide: (source) => taskSources.add(run, source),
    onChange: (heard) => owned(run, onRuns(() => guarded(run, () => heard(runsNow())))),
  };
}
