/** What the panels of Brisa need to offer themselves to plugins. */
import { failure, said } from "../../database/format";
import { asProblem, problem } from "./errors";
import { isWhole, plainWhole, whereIs } from "./may";
import { projectOf } from "./projects";

export const dockOf = (root: string) => {
  const open = projectOf(root);
  if (!open) throw problem("cancelled", "The project is closed");
  return open.dock;
};

export const fullOf = (root: string, path: string) => (/^([a-z]:)?[\\/]/i.test(path) ? path : `${root}/${path}`);

/** A file of the project, for what a plugin names. */
export function insideOf(root: string, path: string) {
  const whole = isWhole(path) ? plainWhole(path) : plainWhole(`${root}/${path}`);
  if (whereIs(whole, { root }) !== "project") throw problem("not-allowed", `${path} is outside the project`);
  return whole;
}

export const hears = (name: string) => (changed: () => void) => {
  window.addEventListener(name, changed);
  return () => window.removeEventListener(name, changed);
};

/** Gives the same list as before while what is in it did not change, as a component that follows it needs. */
export const steady = <T,>(read: () => T[]) => {
  let last: T[] = [];
  return () => {
    const now = read();
    if (now.length !== last.length || now.some((it, i) => it !== last[i])) last = now;
    return last;
  };
};

/** The commands of a panel fail with things of their own. */
export const plainly = <T,>(answer: Promise<T>): Promise<T> => answer.catch((error) => {
  throw typeof error === "object" && error && "kind" in error ? problem("failed", said(failure(error))) : asProblem(error);
});
