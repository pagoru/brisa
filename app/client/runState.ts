/** What a task's run is called and how it ended. */
import type { Task } from "./findTasks";

export type RunState = "running" | "stopping" | "done" | "failed" | "stopped";
type Named = Pick<Task, "name" | "command" | "cwd">;

/** One run per task and project. Docker's commands can share a name, so the command counts too. */
export const runId = (root: string, { cwd, name, command }: Named) => `task:${JSON.stringify([root, cwd, name, command])}`;

/** The title of its tab: with its folder when that is not the project's. */
export const runTitle = (root: string, { name, cwd }: Named) => (cwd.startsWith(`${root}/`) ? `${name} (${cwd.slice(root.length + 1)})` : name);

/** What a shell answers for a program that Ctrl+C ended. */
const INTERRUPTED = 130;
/** A task that ends this long after Ctrl+C was typed ended because of it. */
const SOON = 10_000;

/** `stopping`: the stop button was pressed. `since`: how long ago Ctrl+C was typed in the console. */
export const endState = (code: number, stopping: boolean, since: number): RunState =>
  stopping || code === INTERRUPTED || since < SOON ? "stopped" : code ? "failed" : "done";
