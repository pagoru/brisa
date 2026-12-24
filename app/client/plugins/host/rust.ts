/**
 * The bridge to the Rust half of a plugin, which the core runs as WebAssembly (app/core/src/plugins/wasm.rs). It asks
 * for things of `brisa` by name, and gets the same answers as a plugin in TypeScript. What cannot be written as
 * JSON goes across as a number: see app/brisa-api/src/host.rs for the forms.
 */
import { createElement } from "react";
import type { Problem, Setting } from "../api/brisa";
import type { Halves } from "./brisa";
import { answerCore, fromBase64, runCore, startCore, stopCore, type CoreEvent, type CoreStart } from "./core";
import { asProblem, problem } from "./errors";
import { write } from "./log";
import { allows } from "./manifest";
import { reportError, tell, type Running } from "./registry";
import { RustView } from "./RustView";
import { createThings } from "./things";

type Reply = { ok?: unknown; error?: { kind: Parameters<typeof problem>[0]; message: string } };
export type Rust = {
  name: string;
  run: (closure: number, input: unknown[]) => Promise<unknown>;
  /** Hears when something that a closure read has changed. */
  follow: (closure: number, heard: () => void) => () => void;
  broke: () => boolean;
};

/** The last answer of a closure for some input, with the times when it was asked and when it asked to be drawn. */
type Said = { value?: unknown; text: string; busy: boolean; more: boolean; asked: number; drawn: number };
/** The same question is not asked again in this time, as many rows are drawn many times. */
const SOON = 300;

let last = 0;
/** A job that does not end when it is asked to is ended. */
const GRACE = 3000;

/** One instance: the plugin itself, or a job of it. */
function createCore(running: Running, own: boolean, heard: { progress?: (part: number, text: string) => void }) {
  const key = `${running.id} ${++last}`;
  const things = createThings();
  const waiting = new Map<number, { done: (value: unknown) => void; fail: (error: unknown) => void }>();
  const followers = new Map<number, Set<() => void>>();
  const quick = new Map<number, Map<string, Said>>();
  let calls = 0, broken: string | undefined, stopped = false;

  const read = (text: string): unknown => {
    const { ok, error } = JSON.parse(text) as Reply;
    if (error) throw problem(error.kind, error.message);
    return decode(ok);
  };
  const run = (closure: number, input: unknown[]) => new Promise<unknown>((done, fail) => {
    if (broken || stopped) return fail(problem(stopped ? "cancelled" : "failed", broken ?? "The plugin was stopped"));
    const call = ++calls;
    waiting.set(call, { done, fail });
    runCore(key, call, closure, JSON.stringify(things.encode(input))).catch((error) => {
      waiting.delete(call);
      fail(asProblem(error));
    });
  });
  const rust: Rust = {
    name: running.id,
    run,
    follow: (closure, heard) => {
      const all = followers.get(closure) ?? new Set();
      followers.set(closure, all.add(heard));
      return () => {
        all.delete(heard);
        if (!all.size) followers.delete(closure);
      };
    },
    broke: () => !!broken,
  };

  /** For what needs an answer now: the last one, while it asks for the next. */
  const answerNow = (closure: number) => (...input: unknown[]) => {
    const all = quick.get(closure) ?? new Map<string, Said>();
    quick.set(closure, all);
    const { name, fixed } = things.nameOf(input);
    const it: Said = all.get(name) ?? { text: "", busy: false, more: false, asked: 0, drawn: 0 };
    all.set(name, it);
    const now = Date.now();
    // This look is the one that the last answer asked for.
    if (now - it.drawn < SOON) return (it.drawn = 0), it.value;
    if (fixed && now - it.asked < SOON) return it.value;
    if (it.busy) return (it.more = true), it.value;
    const ask = async () => {
      it.busy = true;
      try {
        do {
          Object.assign(it, { more: false, asked: Date.now() });
          const value = await run(closure, input), text = JSON.stringify(value) ?? "";
          // Its closures are new ones, also when it looks the same.
          it.value = value;
          if (text === it.text) continue;
          Object.assign(it, { text, drawn: Date.now() });
          tell();
        } while (it.more);
      } catch (error) {
        if (!stopped) reportError(running, error);
      }
      it.busy = false;
    };
    void ask();
    return it.value;
  };

  /** What the plugin gave, with its closures as functions. */
  function decode(value: unknown): unknown {
    if (value === null) return undefined;
    if (Array.isArray(value)) return value.map(decode);
    if (typeof value !== "object") return value;
    const it = value as Record<string, unknown>;
    if (typeof it.$fn === "number") {
      const id = it.$fn;
      return (...input: unknown[]) => run(id, input);
    }
    if (typeof it.$draw === "number") {
      const id = it.$draw;
      return (props: unknown) => createElement(RustView, { rust, id, props });
    }
    if (typeof it.$quick === "number") return answerNow(it.$quick);
    if (typeof it.$ref === "number") return things.get(it.$ref);
    if (typeof it.$bytes === "string") return fromBase64(it.$bytes);
    return Object.fromEntries(Object.entries(it).flatMap(([name, value]) => (value === null ? [] : [[name, decode(value)]])));
  }

  type Question = { on?: number | null; do: string; with: unknown[]; drop?: number[] };
  const ask = async (id: number, text: string, special: Record<string, (...input: never[]) => unknown>) => {
    let answer: string;
    try {
      const { on, do: name, with: input, drop = [] } = JSON.parse(text) as Question;
      const values = input.map(decode);
      drop.forEach(things.drop);
      const value = typeof on !== "number" && Object.hasOwn(special, name)
        ? await (special[name] as (...input: unknown[]) => unknown)(...values)
        : await reach(typeof on === "number" ? things.get(on) : running.brisa, name, values);
      answer = JSON.stringify({ ok: things.encode(value) ?? null });
    } catch (error) {
      const { kind, message } = asProblem(error);
      answer = JSON.stringify({ error: { kind, message } });
    }
    if (!stopped) await answerCore(key, id, answer).catch(() => {});
  };
  type Told = { log?: string; error?: NonNullable<Reply["error"]>; again?: number[]; progress?: [number, string]; drop?: number[]; broke?: string };
  const say = ({ log, error, again, progress, drop, broke }: Told) => {
    if (log !== undefined) write(running.id, log, undefined, running.root);
    if (error) reportError(running, problem(error.kind, error.message));
    if (progress) heard.progress?.(...progress);
    drop?.forEach(things.drop);
    if (broke) {
      broken = broke;
      reportError(running, problem("failed", broke));
      waiting.forEach(({ fail }) => fail(problem("failed", broke)));
      waiting.clear();
      followers.forEach((all) => all.forEach((heard) => heard()));
    }
    for (const id of again ?? []) followers.get(id)?.forEach((heard) => heard());
    const looks = again?.flatMap((id) => [...(quick.get(id)?.values() ?? [])]) ?? [];
    looks.forEach((it) => (it.asked = it.drawn = 0));
    if (looks.length) tell();
  };

  const start = async (special: Record<string, (...input: never[]) => unknown>, job?: CoreStart["job"]) => {
    const { id: plugin, root, permissions } = running;
    const hear = (event: CoreEvent) => {
      if ("ask" in event) return void ask(...event.ask, special);
      if ("say" in event) return say(JSON.parse(event.say) as Told);
      const [call, answer] = event.ran, it = waiting.get(call);
      waiting.delete(call);
      if (!it) return;
      try {
        if ("Err" in answer) it.fail(problem("failed", answer.Err));
        else it.done(read(answer.Ok));
      } catch (error) {
        it.fail(error);
      }
    };
    const text = await startCore({ key, plugin, own, root, reads: allows(permissions, "files", "read"), job }, hear).catch((error) => {
      throw asProblem(error);
    });
    return read(text);
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    waiting.forEach(({ fail }) => fail(problem("cancelled", "The plugin was stopped")));
    waiting.clear();
    void stopCore(key);
  };
  return { start, stop, askToStop: () => void stopCore(key, false), encode: things.encode };
}

/** Something by its name with dots, called when it is a function. */
export async function reach(from: unknown, name: string, input: unknown[]): Promise<unknown> {
  if (!name) return (from as (...input: unknown[]) => unknown)(...input);
  if (name === "$ended") {
    const heard = input[0] as (code: number) => unknown;
    void (from as { ended: Promise<number> }).ended.then(heard);
    return () => {};
  }
  let holder: unknown, value = from;
  for (const part of name.split(".")) {
    holder = value;
    // Only what the API has, and not what every object does.
    value = holder && (typeof holder === "object" || typeof holder === "function") && part in holder && !(part in Object.prototype) ? (holder as Record<string, unknown>)[part] : undefined;
    if (value === undefined && part !== name.split(".").at(-1)) throw problem("not-found", `There is no brisa.${name}`);
  }
  return typeof value === "function" ? (value as (...input: unknown[]) => unknown).apply(holder, input) : value;
}

/** Runs the Rust half of a plugin in a project. `start` begins it, once `brisa` is there. */
export function createRust(running: Running, own: boolean, ready: Promise<unknown>): Halves & { start: () => Promise<void> } {
  const answers: Halves["answers"] = new Map();
  const mine = new Map<string, (input: unknown) => Promise<unknown>>();
  let begun: Promise<unknown> | undefined;

  const runJob = async (name: string, input: unknown, signal: AbortSignal, progress?: (part: number, text: string) => void) => {
    const core = createCore(running, own, { progress });
    running.stops.push(core.stop);
    let late: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      core.askToStop();
      late = setTimeout(core.stop, GRACE);
    };
    signal.addEventListener("abort", ask, { once: true });
    if (signal.aborted) ask();
    try {
      return await core.start(special, { name, input: JSON.stringify([core.encode(input) ?? null]) });
    } finally {
      clearTimeout(late);
      signal.removeEventListener("abort", ask);
      running.stops.splice(running.stops.indexOf(core.stop) >>> 0, 1);
      core.stop();
    }
  };

  /** What is not the same in both languages. */
  const special = {
    call: async (name: string, input: unknown) => {
      if (!answers.has(name)) await ready;
      const answer = answers.get(name);
      if (!answer) throw problem("not-found", `The TypeScript half does not answer “${name}”`);
      return answer(input);
    },
    answer: (name: string, answer: (input: unknown) => Promise<unknown>) => {
      mine.set(name, answer);
      return () => void mine.delete(name);
    },
    "dialogs.$pick": (title: string, items: string[]) =>
      running.brisa.dialogs.pick({ title, items: items.map((label, at) => ({ label, at })), label: (it) => it.label }).then((it) => it?.at),
    "jobs.$start": (title: string, name: string, input: unknown) => {
      let stop = () => {};
      const ended = running.brisa.jobs.start(title, (job) => {
        const both = new AbortController();
        stop = () => both.abort();
        job.signal.addEventListener("abort", stop);
        return runJob(name, input, both.signal, job.progress);
      });
      // Background Tasks shows what failed.
      ended.catch(() => {});
      return {
        onEnd: (heard: (value: unknown, error?: unknown) => unknown) => {
          void ended.then((value) => heard(value), (error) => heard(undefined, asProblem(error)));
          return () => {};
        },
        stop: () => stop(),
      };
    },
    "problems.$scan": (name: string, job: string) => running.brisa.problems.scan(name, (signal) => runJob(job, undefined, signal) as Promise<Record<string, Problem[]>>),
    "net.$fetch": async (url: string, init: { method: string; headers: [string, string][]; body?: Uint8Array<ArrayBuffer> }) => {
      const answer = await running.brisa.net.fetch(url, init);
      return { status: answer.status, headers: [...answer.headers], body: new Uint8Array(await answer.arrayBuffer()) };
    },
    "settings.$add": ({ name, ...setting }: Setting & { name: string }) => {
      const before = new Set(running.offs);
      running.brisa.settings.add({ [name]: setting as Setting });
      return [...running.offs].find((off) => !before.has(off)) ?? (() => {});
    },
    "plugins.$call": (id: string, name: string, input: unknown) => reach(running.brisa.plugins.use(id as never), name, [input]),
  } satisfies Record<string, (...input: never[]) => unknown>;

  const core = createCore(running, own, {});
  return {
    answers,
    ask: async (name, input) => {
      if (!mine.has(name)) await begun;
      const answer = mine.get(name);
      if (!answer) throw problem("not-found", `The Rust half does not answer “${name}”`);
      return answer(input);
    },
    start: async () => {
      // After what the plugin does when it stops, which may still ask for things.
      running.offs.add(core.stop);
      await (begun = core.start(special));
    },
  };
}
