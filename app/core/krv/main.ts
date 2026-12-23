/**
 * The Deno KRV databases of one project. Brisa starts it when the panel first needs it, with the project's folder and
 * one for its own state. Each line of input asks something, `{ id, method, key, args }`, and gets one of output.
 */
import { failureOf } from "./failure.ts";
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

const encoder = new TextEncoder();
let last = Promise.resolve();
/** One line at a time, whole. */
const answer = (line: Any) => void (last = last.then(async () => {
  const bytes = encoder.encode(`${JSON.stringify(line)}\n`);
  for (let at = 0; at < bytes.length;) at += await Deno.stdout.write(bytes.subarray(at));
}));

let rest = "";
for await (const chunk of Deno.stdin.readable.pipeThrough(new TextDecoderStream())) {
  const lines = (rest + chunk).split("\n");
  rest = lines.pop()!;
  for (const line of lines) {
    if (!line.trim()) continue;
    const { id, method, key = "", args = {} } = JSON.parse(line);
    void (async () => (OPEN.has(method) ? service.ask(key, method, args) : methods[method]?.(key, args)))()
      .then((value) => answer({ id, value: value ?? null }), (e) => answer({ id, error: failureOf(e) }));
  }
}
Deno.exit();
