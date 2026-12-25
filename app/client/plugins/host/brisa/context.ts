/** What each part of the API needs to know: the plugin, its project, and what it may do. */
import { choose } from "../../../dialog";
import { projectOf } from "../projects";
import { problem } from "../errors";
import { allows, type PermissionMap } from "../manifest";
import { trusted } from "../../../trust/trust";
import { plainly, reportError, type Running } from "../registry";

export type Context = {
  run: Running;
  /** Fails when plugin.json does not ask for it. */
  need: (name: keyof PermissionMap, value?: string) => void;
  has: (name: string, value?: string) => boolean;
  ask: (name: string, value: string, why: string) => Promise<boolean>;
};

/** What people allowed for good, by plugin and project. In the window and not in the files of the plugin, which it can write. */
const ALLOWED = "brisa.plugins.allowed";
type Allowed = Record<string, Record<string, string[]>>;
const allowed = (): Allowed => JSON.parse(localStorage.getItem(ALLOWED) ?? "{}");
const isAllowed = ({ id, root }: Running, key: string) => !!allowed()[id]?.[root]?.includes(key);
function allow({ id, root }: Running, key: string) {
  const all = allowed();
  localStorage.setItem(ALLOWED, JSON.stringify({ ...all, [id]: { ...all[id], [root]: [...(all[id]?.[root] ?? []), key] } }));
}
/** For a plugin that is gone: another one with its name asks again. */
export function forgetAllowed(id: string) {
  const { [id]: _, ...others } = allowed();
  localStorage.setItem(ALLOWED, JSON.stringify(others));
}
/** The most of its own words that a plugin gets in a question. */
const WHY = 300;

export function createContext(run: Running): Context {
  const once = new Set<string>();
  const has = (name: string, value?: string) => allows(run.permissions, name, value) || (value !== undefined && once.has(`${name} ${value}`));
  const need = (name: keyof PermissionMap, value?: string) => {
    if (name === "run" && !trusted(run.root)) throw problem("not-allowed", "This project is not trusted, so no program runs in it");
    if (has(name, value)) return;
    const wanted = value === undefined ? `"${name}": true` : (name === "run" || name === "net") && value !== "any" ? `"${name}": ["${value}"]` : `"${name}": "${value}"`;
    const error = problem("not-allowed", `This needs ${wanted} in the permissions of plugin.json`);
    reportError(run, error);
    throw error;
  };
  const ask = async (name: string, value: string, why: string) => {
    if (has(name, value)) return true;
    // Only what is said one by one: a program, or an address.
    if (name !== "run" && name !== "net") throw problem("failed", "Only programs (run) and addresses (net) can be asked for");
    if (!/^[^\s\p{C}]{1,200}$/u.test(value)) throw problem("failed", "Ask for one program or address, without spaces");
    const key = `${name} ${value}`;
    if (isAllowed(run, key)) {
      once.add(key);
      return true;
    }
    const what = name === "run" ? `run ${value === "any" ? "any program" : value}` : `connect to ${value === "any" ? "any address" : value}`;
    const text = `${run.id} wants to ${what}. It says:\n\n${String(why).slice(0, WHY)}`;
    const answer = await plainly(() => choose(text, { title: "Allow this?", kind: "warning" }, ["No", "Always in This Project", "Allow Once"], "No"));
    if (answer === "No") return false;
    once.add(key);
    if (answer !== "Allow Once") allow(run, key);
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
