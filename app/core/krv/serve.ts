/**
 * Answers what the app asks a service, which is a process: each line of input is `{ id, method, key, args }`, and gets
 * one of output.
 */
import { failureOf } from "./failure.ts";
import type { Any } from "./shape.ts";

export async function serve(work: (method: string, key: string, args: Any) => unknown) {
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
      void (async () => await work(method, key, args))()
        .then((value) => answer({ id, value: value ?? null }), (e) => answer({ id, error: failureOf(e) }));
    }
  }
  Deno.exit();
}
