/** The files of one project as the worker knows them. Apart from the worker so that tests can use it. */
import type { Project } from "./engine";
import { definitions, suggest } from "./ask";
import { namesIn, type Names } from "./names";
import { Unit } from "./unit";

export type IndexFile = { path: string; stamp: string } & Names;
export type Index = { changed: IndexFile[]; gone: string[] };
/** `open` has the unsaved text of the PHP files in editors, `texts` the files asked for before. */
export type Question = {
  kind: "suggest" | "definitions";
  root: string;
  path: string;
  text: string;
  offset: number;
  index?: Index;
  open: Record<string, string>;
  texts: Record<string, string | null>;
};
/** With files in `missing`, the answer may change once they are read. */
export type Answer = { found: ReturnType<typeof suggest> | ReturnType<typeof definitions>; missing: string[] };

/** Parsed files kept. A question rarely needs more than a few. */
const KEPT = 150;
/** Limit fresh reads per round, including when a name occurs in thousands of files. */
const BATCH = 12;
const MAX_FILES = 24;

export class State {
  /** Disk names must survive an unsaved rename, even when the editor closes without saving. */
  private readonly disk = new Map<string, Names>();
  private readonly names = new Map<string, Names>();
  private readonly byDeclared = new Map<string, Set<string>>();
  private readonly byCalled = new Map<string, Set<string>>();
  /** Files from the disk, the last one used at the end. `null` could not be read. */
  private readonly units = new Map<string, Unit | null>();
  private readonly open = new Map<string, Unit>();

  private drop(path: string) {
    const old = this.names.get(path);
    if (!old) return;
    for (const [names, by] of [[old.declares, this.byDeclared], [old.calls, this.byCalled]] as const) {
      for (const name of names) {
        const files = by.get(name);
        if (files?.delete(path) && !files.size) by.delete(name);
      }
    }
    this.names.delete(path);
  }

  private put(path: string, names: Names) {
    if (this.names.get(path) === names) return;
    this.drop(path);
    this.names.set(path, names);
    const { declares, calls } = names;
    for (const [names, by] of [[declares, this.byDeclared], [calls, this.byCalled]] as const) {
      for (const name of names) by.set(name, (by.get(name) ?? new Set()).add(path));
    }
  }

  update(index: Index) {
    for (const gone of index.gone) {
      this.disk.delete(gone);
      if (!this.open.has(gone)) this.drop(gone);
      this.units.delete(gone);
    }
    for (const file of index.changed) {
      this.disk.set(file.path, file);
      this.units.delete(file.path);
      if (!this.open.has(file.path)) this.put(file.path, file);
    }
  }

  answer({ kind, path, text, offset, index, open, texts }: Question): Answer {
    if (index) this.update(index);
    for (const [file, read] of Object.entries(texts)) {
      if (this.disk.has(file)) this.units.set(file, read === null ? null : new Unit(file, read));
    }
    const now = { ...open, [path]: text };
    for (const file of this.open.keys()) {
      if (file in now) continue;
      this.open.delete(file);
      const disk = this.disk.get(file);
      if (disk) this.put(file, disk);
      else this.drop(file);
    }
    for (const [file, content] of Object.entries(now)) {
      if (this.open.get(file)?.text === content) continue;
      const saved = this.units.get(file);
      this.open.set(file, saved?.text === content ? saved : new Unit(file, content));
      this.put(file, saved?.text === content ? this.disk.get(file)! : namesIn(content));
    }

    const missing = new Set<string>();
    const visited = new Set<string>();
    const project: Project = {
      declaring: (name) => this.byDeclared.get(name) ?? [],
      calling: (name) => this.byCalled.get(name) ?? [],
      unit: (file) => {
        const editing = this.open.get(file);
        if (editing) return editing;
        if (visited.size >= MAX_FILES && !visited.has(file)) return;
        visited.add(file);
        const known = this.units.get(file);
        if (known === undefined) {
          if (missing.size < BATCH) missing.add(file);
          return;
        }
        this.units.delete(file);
        this.units.set(file, known);
        return known ?? undefined;
      },
    };
    const found = kind === "suggest" ? suggest(project, path, text, offset) : definitions(project, path, text, offset);
    for (const old of this.units.keys()) {
      if (this.units.size <= KEPT) break;
      this.units.delete(old);
    }
    return { found, missing: [...missing] };
  }
}
