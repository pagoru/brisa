/** What plugins put in the way of what Brisa does. See docs/plugins/api/hooks.md. */
import { baseName } from "../../project";
import type { HookPoints } from "../api/brisa";
import { asProblem } from "./errors";
import { hooks, reportError, type Running } from "./registry";

type Points = { [K in keyof HookPoints]: HookPoints[K] };
type Input<N extends keyof Points> = Parameters<Points[N]>;
type Output<N extends keyof Points> = Awaited<ReturnType<Points[N]>>;

/** A hook that does not answer must not hold up the window. */
const PATIENCE = 2000;

/** Waits for a hook. The time that it waits for `next` does not count. */
function patiently<T>(owner: Running, name: string, run: (pause: <R>(work: Promise<R>) => Promise<R>) => Promise<T>, late: () => Promise<T>): Promise<T> {
  return new Promise((done, fail) => {
    let timer: ReturnType<typeof setTimeout>;
    const start = () => {
      timer = setTimeout(() => {
        reportError(owner, new Error(`Its hook on ${name} took longer than 2 seconds, so Brisa went on without it`));
        late().then(done, fail);
      }, PATIENCE);
    };
    const pause = async <R>(work: Promise<R>) => {
      clearTimeout(timer);
      try {
        return await work;
      } finally {
        start();
      }
    };
    start();
    Promise.resolve().then(() => run(pause)).then(done, fail).finally(() => clearTimeout(timer));
  });
}

/** Whether a plugin hooks this in a project. */
export const hooked = (root: string, name: keyof Points) => hooks.any() && hooks.in(root).some(({ it }) => it.name === name);

/** Does what Brisa does, `run`, with the hooks around it. */
export async function through<N extends keyof Points>(root: string, name: N, run: (...input: Input<N>) => Promise<Output<N>>, ...input: Input<N>): Promise<Output<N>> {
  if (!hooked(root, name)) return run(...input);
  const mine = hooks.in(root).filter(({ it }) => it.name === name);
  type Run = (...input: Input<N>) => Promise<Output<N>>;
  type Any = (...input: unknown[]) => unknown;
  for (const { owner, it } of mine) {
    if (it.at === "before") await patiently(owner, name, async () => void (await (it.run as Any)(...input)), async () => {});
  }
  let next: Run = run;
  // The plugin that came last is asked first.
  for (const { owner, it } of mine) {
    if (it.at !== "around") continue;
    const inner = next;
    next = (...given) => {
      let going: Promise<Output<N>> | undefined;
      return patiently<Output<N>>(owner, name, (pause) => {
        const go: Run = (...changed) => pause(going = inner(...changed));
        return Promise.resolve((it.run as Any)(go, ...given)) as Promise<Output<N>>;
      }, () => going ?? inner(...given));
    };
  }
  const result = await next(...input);
  for (const { owner, it } of mine) {
    if (it.at === "after") await patiently(owner, name, async () => void (await (it.run as Any)(result, ...input)), async () => {}).catch((error) => reportError(owner, error));
  }
  return result;
}

/** What to say when a hook stopped something. */
export const refusal = (path: string, error: unknown) => `${baseName(path)}: ${asProblem(error).message}`;
