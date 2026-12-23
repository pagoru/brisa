/**
 * The plain Deno KV databases of one project. Brisa starts it when the panel first needs it, with the project's folder,
 * one for its own state, and the files that Deno keeps for the project, by its `deno.json`.
 */
import { serve } from "../krv/serve.ts";
import { Service } from "./service.ts";

const [root, dir, own = "{}"] = Deno.args;
Deno.mkdirSync(dir, { recursive: true });
const service = new Service(root, dir, JSON.parse(own));

// deno-lint-ignore no-explicit-any
const methods: Record<string, (key: string, a: any) => unknown> = {
  databases: () => service.databases(),
  info: (key, a) => service.info(key, a.general),
  refresh: (key) => service.refresh(key),
  version: (key) => service.version(key),
  choose: (_, a) => service.choose(a.choice),
  setup: (key, a) => service.setup(key, a.app, a.file),
  ready: (key, a) => service.ready(key, a),
  app: (_, a) => service.app(a.path),
  default: (key) => service.default(key),
  forget: (key) => service.forget(key),
  copy: (key, a) => service.copy(key, a.backup),
  backups: (key) => service.backups(key),
  snapshot: (key, a) => service.snapshot(key, a.general),
  return: (key, a) => service.back(key, a.name, a.general),
  drop: (key, a) => service.drop(key, a.name),
  remove_file: (key) => service.removeFile(key),
  move: (key, a) => service.move(key, a.path),
  set: (key, a) => service.set(key, a.options),
  secrets: (key, a) => service.secrets(key, a.secrets),
  tree: (key, a) => service.tree(key, a.prefix),
  list: (key, a) => service.list(key, a.page),
  count: (key, a) => service.count(key, a.prefix),
  get: (key, a) => service.get(key, a.entry),
  save: (key, a) => service.save(key, a.entry, a.general),
  cells: (key, a) => service.cells(key, a.changes, a.general),
  delete: (key, a) => service.remove(key, a.keys),
  clear: (key, a) => service.clear(key, a.prefix, a.general),
  related: (key, a) => service.related(key, a.entry),
  draft: (key, a) => service.draft(key, a.prefix, a.like),
  test: (key) => service.test(key),
  fill: (key, a) => service.fill(key, a.prefix, a.count),
  run: (key, a) => service.run(key, a.name, a.text, a.write),
  stop: (key) => service.stop(key),
};
await serve((method, key, args) => methods[method]?.(key, args));
