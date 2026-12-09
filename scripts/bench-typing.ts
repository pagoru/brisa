/**
 * Types into a large TypeScript file against the real type service while a project scan is queued, and
 * prints how long completions took. Compare a service file before and after a change:
 *
 *   git show master:app/core/types/main.ts > app/core/types/main.before.ts
 *   deno run -A scripts/bench-typing.ts app/core/types/main.before.ts
 *   deno run -A scripts/bench-typing.ts app/core/types/main.ts
 *
 * Optional second argument: the project folder (default: this repository).
 */
const [service, folder = Deno.cwd()] = Deno.args;
const root = await Deno.realPath(folder);
const target = `${root}/app/core/types/main.ts`;
const KEYS = 60;
const GAP_MS = 120;

const child = new Deno.Command("deno", {
  args: ["run", "-A", "--config", `${root}/app/core/types/deno.jsonc`, service, root],
  stdin: "piped",
  stdout: "piped",
  stderr: "null",
}).spawn();
const out = child.stdin.getWriter();
const waiting = new Map<number, (r: { result?: unknown; error?: string }) => void>();
let id = 0;
(async () => {
  let buffer = "";
  for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    for (let end; (end = buffer.indexOf("\n")) >= 0;) {
      const reply = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      waiting.get(reply.id)?.(reply);
    }
  }
})();
const call = (method: string, params: Record<string, unknown> = {}) =>
  new Promise<{ result?: any; error?: string }>((done) => {
    const mine = ++id;
    waiting.set(mine, done);
    out.write(new TextEncoder().encode(JSON.stringify({ id: mine, method, path: "", ...params }) + "\n"));
  });
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.ceil((p / 100) * xs.length) - 1];

const sources: string[] = (await call("sources")).result;
let text = await Deno.readTextFile(target);
const at = text.indexOf("function hover(") + "function hover(".length;
// Warm up: the editor's own service builds its program for the file.
await call("complete", { path: target, content: text, offset: at });

// The background scan: every file queued at once, as it piles up behind a busy service.
const scan = sources.filter((f) => f !== target).slice(0, 40).map((path) => call("problems", { path }));

const times: number[] = [];
let content = text;
for (let i = 0; i < KEYS; i++) {
  content = content.slice(0, at + i) + "s" + content.slice(at + i);
  const began = performance.now();
  const reply = await call("complete", { path: target, content, offset: at + i + 1 });
  if (reply.error !== "cancelled") times.push(performance.now() - began);
  await new Promise((done) => setTimeout(done, GAP_MS));
}
await Promise.all(scan);
const f = (n: number) => `${Math.round(n)} ms`;
console.log(`${service}: ${times.length} completions while ${scan.length} files were queued for the scan`);
console.log(`  slower than 100 ms: ${times.filter((t) => t > 100).length}`);
console.log(`  p50 ${f(percentile(times, 50))}   p95 ${f(percentile(times, 95))}   max ${f(Math.max(...times))}`);
child.kill();
