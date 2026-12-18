/** Asks a worker about one project and supplies only the files it requests. */
import { phpIndex, readFile } from "../../backend";
import { buffers } from "../../editor/buffers";
import { onSettings, setting } from "../../settings/store";
import { isPhp } from "../files";
import type { Suggestions } from "./ask";
import type { Answer, Question } from "./state";
import type { Place } from "./types";

/** A chain such as f() calling g() can need several rounds of reads. */
const MAX_ROUNDS = 8;
const MAX_TIME = 3000;

type Reply = { id: number; answer?: Answer; error?: string };
const projects = new Map<string, Project>();

class Project {
  private readonly worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, [(answer: Answer) => void, (error: Error) => void]>();
  private readonly stamps = new Map<string, string>();
  private last = 0;
  private looking?: Promise<void>;
  stale = true;

  constructor(readonly root: string) {
    this.worker.onmessage = ({ data: { id, answer, error } }: MessageEvent<Reply>) => {
      const [done, failed] = this.waiting.get(id) ?? [];
      this.waiting.delete(id);
      if (answer) done?.(answer);
      else failed?.(new Error(error));
    };
    this.worker.onerror = () => this.close();
    this.worker.onmessageerror = () => this.close();
  }

  close() {
    if (projects.get(this.root) !== this) return;
    projects.delete(this.root);
    this.worker.terminate();
    for (const [, failed] of this.waiting.values()) failed(new Error("PHP inference stopped"));
    this.waiting.clear();
  }

  /** Send each change once, ahead of all questions waiting for the same scan.
   * Even a canceled completion may have started the first scan. */
  refresh() {
    if (this.looking) return this.looking;
    if (!this.stale) return;
    this.stale = false;
    this.looking = phpIndex(this.root, Object.fromEntries(this.stamps)).then((index) => {
      if (projects.get(this.root) !== this) return;
      this.worker.postMessage({ index });
      for (const { path, stamp } of index.changed) this.stamps.set(path, stamp);
      for (const path of index.gone) this.stamps.delete(path);
    }).catch(() => {
      // The open files are still useful if the disk cannot be indexed.
      this.stale = true;
    }).finally(() => { this.looking = undefined; });
    return this.looking;
  }

  post(question: Question): Promise<Answer> {
    const id = ++this.last;
    return new Promise((done, failed) => {
      this.worker.postMessage({ id, question });
      this.waiting.set(id, [done, failed]);
    });
  }
}

window.addEventListener("brisa:fs", (event) => {
  const project = projects.get((event as CustomEvent<string>).detail);
  if (project) project.stale = true;
});

onSettings(() => {
  if (!setting("languages.php.arrayKeys")) for (const project of projects.values()) project.close();
});

export const infersArrays = (path: string) => isPhp(path) && setting("languages.php.arrayKeys");

async function ask(kind: Question["kind"], root: string, path: string, text: string, offset: number, dropped: () => boolean) {
  const project = projects.get(root) ?? new Project(root);
  projects.set(root, project);
  const empty = kind === "suggest" ? null : [];
  let found: Answer["found"] = empty;
  let expired = false;
  let running = false;
  const stopped = () => expired || dropped() || projects.get(root) !== project;

  const run = async () => {
    await project.refresh();
    if (stopped()) return empty;
    const open = Object.fromEntries([...buffers]
      .filter(([file, it]) => it.root === root && file !== path && isPhp(file))
      .map(([file, it]) => [file, it.text().replace(/\r\n/g, "\n")]));
    let texts: Question["texts"] = {};
    for (let round = 1; round <= MAX_ROUNDS && !stopped(); round++) {
      running = true;
      const answer = await project.post({ kind, root, path, text, offset, open, texts });
      running = false;
      found = answer.found;
      if (!answer.missing.length || round === MAX_ROUNDS || stopped() || project.stale) break;
      texts = Object.fromEntries(await Promise.all(answer.missing.map(async (file) =>
        [file, await readFile(file).then((it) => it.replace(/\r\n/g, "\n"), () => null)])));
    }
    return stopped() ? empty : found;
  };

  // Include disk waits and parsing. A stuck parser must not hold up the next question.
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<Answer["found"]>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(found);
      if (running) project.close();
    }, MAX_TIME);
  });
  return Promise.race([run(), timeout]).finally(() => clearTimeout(timer));
}

/** Offsets count each line break once, as in the editor. */
export const suggestKeys = (root: string, path: string, text: string, offset: number, dropped = () => false) =>
  ask("suggest", root, path, text, offset, dropped) as Promise<Suggestions | null>;
export const keyDefinitions = (root: string, path: string, text: string, offset: number) =>
  ask("definitions", root, path, text, offset, () => false) as Promise<Place[]>;

export function forgetArrays(root: string) {
  projects.get(root)?.close();
}
