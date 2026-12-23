/**
 * The Deno KRV databases of one project. Brisa starts it when the panel first needs it, with the project's folder and
 * one for its own state.
 */
import { serve } from "./serve.ts";
import { Service } from "./service.ts";
import type { Any } from "./shape.ts";

const [root, dir] = Deno.args;
Deno.mkdirSync(dir, { recursive: true });
const service = new Service(root, dir);

const methods: Record<string, (key: string, a: Any) => unknown> = {
  databases: () => service.databases(),
  stamp: (key) => service.stamp(key),
  refresh: (key) => service.refresh(key),
  version: (key) => service.version(key),
  project: (key, a) => service.project(key, a.general),
  place: (key, a) => service.place(key, a.places),
  apply: (key, a) => service.apply(key, a, a.general),
  preview: (key, a) => service.preview(key, a.model),
  check: (key, a) => service.check(key, a.model),
  undo: (key, a) => service.undo(key, a.general),
  migrate: (key, a) => service.migrate(key, a.general, a.upTo),
  choose: (_, a) => service.choose(a.choice),
  setup: (key, a) => service.setup(key, a),
  ready: (key, a) => service.ready(key, a),
  forget: (key) => service.forget(key),
  adopt: (key, a) => service.adopt(key, a.general),
  default: (key) => service.default(key),
  copy: (key, a) => service.copy(key, a.backup),
  keep: (key) => service.keep(key),
  backups: (key) => service.backups(key),
  snapshot: (key, a) => service.snapshot(key, a.general),
  return: (key, a) => service.back(key, a.name, a.general),
  drop: (key, a) => service.drop(key, a.name),
  export: (key, a) => service.export(key, a.password),
  import: (key, a) => service.import(key, a.data, a.password, a.general),
  empty: (key, a) => service.empty(key, a.general),
  remove_file: (key) => service.removeFile(key),
  move: (key, a) => service.move(key, a.path),
  set: (key, a) => service.set(key, a.options),
  secrets: (key, a) => service.secrets(key, a.secrets),
  there: (_, a) => service.there(a.path),
  paths: (_, a) => service.paths(a.paths),
  run: (key, a) => service.run(key, a.name, a.text, a.write),
  stop: (key) => service.stop(key),
};
const OPEN = new Set(["tables", "rows", "save", "insert", "refs", "delete", "restore", "compare", "purge", "names", "test", "fill"]);

await serve((method, key, args) => (OPEN.has(method) ? service.ask(key, method, args) : methods[method]?.(key, args)));
