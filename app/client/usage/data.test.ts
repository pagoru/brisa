import { averaged, type Found, gpuLabels, isFull, level, type Machine, named, roundUp, type Sample, unbroken } from "./data.ts";

const same = (got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
};
const sample = (at: number, cpu = 10): Sample => ({ at, cpu: { ours: cpu / 2, all: cpu }, gpus: [], memory: { ours: 1, all: 4 }, disk: { ours: 0, all: 0 } });
const machine: Machine = { cpu: "", cores: 4, gpus: [], memory: 8, disk: { name: "/", size: 100, free: 25 } };
const found = (kind: Found["kind"], name: string, detail = "", count = 1): Found => ({ kind, name, detail, count, ours: kind !== "program", cpu: 1, gpus: [], memory: 1, disk: 0 });

Deno.test("levels are percentages, and only what is known", () => {
  same(level("memory", sample(0), machine), { ours: 12.5, all: 50 });
  same(level("disk", sample(0), machine), { ours: 0, all: 75 });
  same(level("gpu", sample(0), machine), undefined);
  same(level("disk", sample(0), { ...machine, disk: { name: "", size: 0, free: 0 } }), undefined);
});

Deno.test("a busy processor is no problem, full memory is", () => {
  same([isFull("cpu", 100, 90), isFull("memory", 90, 90), isFull("disk", 89, 90)], [false, true, false]);
});

Deno.test("a long time is averaged to few points", () => {
  const points = averaged(Array.from({ length: 100 }, (_, n) => sample(n * 1000, n % 2 ? 20 : 10)), 99_000, 100_000, 10);
  same(points.length, 10);
  same(points[1].cpu, { ours: 7.5, all: 15 });
  same(points[1].gpus, []);
});

Deno.test("a share that is not told stays unknown", () => {
  const point = averaged([{ ...sample(0), gpus: [{ all: 30 }, null] }], 0, 1000, 1)[0];
  same(point.gpus, [{ all: 30 }, null]);
});

Deno.test("each GPU is averaged by itself, over the time it told", () => {
  const at = (at: number, gpus: Sample["gpus"]) => ({ ...sample(at), gpus });
  const point = averaged([at(0, [{ ours: 2, all: 10 }, null]), at(1, [{ ours: 4, all: 30 }, { ours: 0, all: 8 }])], 1, 1000, 1)[0];
  same(point.gpus, [{ ours: 3, all: 20 }, { ours: 0, all: 8 }]);
});

Deno.test("of several GPUs the busiest shows, unless one is asked for", () => {
  const two = { ...sample(0), gpus: [{ ours: 1, all: 20 }, { all: 70 }, null] };
  same(level("gpu", two, machine), { all: 70 });
  same([0, 1, 2].map((n) => level("gpu", two, machine, n)?.all), [20, 70, undefined]);
  same(named([{ ...found("program", "game"), gpus: [3, 60, null] }], "/p", () => undefined)[0].gpu, 60);
  same(named([{ ...found("program", "game"), gpus: [null] }], "/p", () => undefined)[0].gpu, undefined);
});

Deno.test("GPUs are told apart", () => {
  const of = (...kinds: boolean[]) => gpuLabels(kinds.map((integrated) => ({ name: "", integrated })));
  same(of(true), ["GPU"]);
  same(of(true, false), ["Integrated GPU", "GPU"]);
  same(of(true, false, false), ["Integrated GPU", "GPU 1", "GPU 2"]);
});

Deno.test("a pause splits the line", () => {
  same(unbroken([sample(0), sample(2000), sample(60_000), sample(62_000)], 15_000).map((it) => it.length), [2, 2]);
  same(unbroken([], 1), []);
});

Deno.test("programs are named by what they are for", () => {
  const run = { id: "r", root: "/p", task: { name: "dev", command: "deno task dev", cwd: "/p/web" } };
  const runs = (pty: string) => (pty === "t1" ? run : undefined);
  const names = (root: string) => named([found("window", ""), found("terminal", "t1"), found("terminal", "t2", "", 3), found("server", "phpactor", "/q"), found("rest", "", "", 7)], root, runs)
    .map((it) => [it.name, it.detail, it.run].filter(Boolean).join(" | "));
  same(names("/p"), ["Brisa | This window and its tools", "dev (web) | deno task dev | r", "Terminal | 3 processes", "phpactor | Language server, q", "7 more programs"]);
  same(names("/q")[1], "dev (web) | deno task dev, p | r");
});

Deno.test("programs of the same name keep apart", () => {
  same(new Set(named([found("program", "node"), found("program", "node")], "/p", () => undefined).map((it) => it.id)).size, 2);
});

Deno.test("scales end at a round number", () => {
  same([roundUp(1e6), roundUp(1.2e6), roundUp(4e6), roundUp(7e6)], [1e6, 2e6, 5e6, 1e7]);
});
