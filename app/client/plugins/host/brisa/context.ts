/** What each part of the API needs to know: the plugin, its project, and what it may do. */
import { choose } from "../../../dialog";
import { projectOf } from "../projects";
import { problem } from "../errors";
import { allows, type PermissionMap } from "../manifest";
import { trusted } from "../../../trust/trust";
import { reportError, type Running } from "../registry";
import { readData, writeData } from "../core";

export type Context = {
  run: Running;
  /** Fails when plugin.json does not ask for it. */
  need: (name: keyof PermissionMap, value?: string) => void;
  has: (name: string, value?: string) => boolean;
  ask: (name: string, value: string, why: string) => Promise<boolean>;
};

const GRANTED = "granted";
/** What people allowed for good, by project. */
type Granted = Record<string, string[]>;

export function createContext(run: Running): Context {
  const once = new Set<string>();
  const has = (name: string, value?: string) => allows(run.permissions, name, value) || (value !== undefined && once.has(`${name} ${value}`));
  const need = (name: keyof PermissionMap, value?: string) => {
    if (name === "run" && !trusted(run.root)) throw problem("not-allowed", "This project is not trusted, so no program runs in it");
    if (has(name, value)) return;
    const wanted = value === undefined ? `"${name}": true` : name === "run" || name === "net" ? `"${name}": ["${value}"]` : `"${name}": "${value}"`;
    const error = problem("not-allowed", `This needs ${wanted} in the permissions of plugin.json`);
    reportError(run, error);
    throw error;
  };
  const ask = async (name: string, value: string, why: string) => {
    if (has(name, value)) return true;
    // Only what is said one by one: a program, or an address.
    if (name !== "run" && name !== "net") throw problem("failed", "Only programs (run) and addresses (net) can be asked for");
    const key = `${name} ${value}`;
    const granted = JSON.parse((await readData(run.id, GRANTED)) ?? "{}") as Granted;
    if (granted[run.root]?.includes(key)) {
      once.add(key);
      return true;
    }
    const answer = await choose(`${why}\n\n${run.id} wants to ${name === "run" ? `run ${value}` : `connect to ${value}`}.`, { title: "Allow this?", kind: "warning" }, ["No", "Always in This Project", "Allow Once"], "No");
    if (answer === "No") return false;
    once.add(key);
    if (answer !== "Allow Once") await writeData(run.id, GRANTED, JSON.stringify({ ...granted, [run.root]: [...(granted[run.root] ?? []), key] }));
    return true;
  };
  return { run, need, has, ask };
}

/** The window of the project. Fails after it closed. */
export function windowOf(root: string) {
  const open = projectOf(root);
  if (!open) throw problem("cancelled", "The project is closed");
  return open;
}
