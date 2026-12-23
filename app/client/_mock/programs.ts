/** What the made-up tasks print, over the commands of a terminal. */
import { tasks } from "./usage";
const live = new Map<string, { say: (t: string) => void; exit: (c: number) => void; timers: any[] }>(), codes = new Map<string, number>();
const g = (t: string) => `\x1b[32m${t}\x1b[0m`, d = (t: string) => `\x1b[2m${t}\x1b[0m`, c = (t: string) => `\x1b[36m${t}\x1b[0m`;
const paths = ["/", "/cart", "/api/stock/MUG-01", "/orders/1042", "/api/orders?status=paid"];
export function spawn({ id, cwd, task, output }: any, send: (id: number, m: any) => void) {
  let index = 0; const raw = (b: Uint8Array) => send(output.id, { index: index++, message: b.buffer }), say = (t: string) => raw(new TextEncoder().encode(t));
  if (!task) return void setTimeout(() => say("\x1b[32m~/my-shop\x1b[0m \x1b[34mmain\x1b[0m $ "), 200);
  const name = task.trim().split(/\s+/).pop()!, timers: any[] = [];
  tasks.set(id, { cwd, command: task, name, from: Date.now() });
  const exit = (code: number) => { if (!live.delete(id)) return; timers.forEach(clearInterval); codes.set(id, code); tasks.get(id)!.to = Date.now(); raw(new Uint8Array()); };
  live.set(id, { say, exit, timers });
  const later = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
  if (name === "build") { later(500, () => say("vite v8.0.4 building for production...\r\n")); later(14000, () => say(`${g("✓")} 1284 modules transformed.\r\n${g("✓ built in 14.2s")}\r\n`)); later(14300, () => exit(0)); }
  else if (name === "test") { for (let i = 0; i < 20; i++) later(400 + i * 450, () => say(`cart case ${i + 1} ... ${g("ok")}\r\n`)); later(9800, () => exit(0)); }
  else { later(500, () => say(`Listening on ${c(cwd.endsWith("admin") ? "http://localhost:5173/" : "http://localhost:8000/")}\r\n`)); let n = 0; timers.push(setInterval(() => say(`${d(new Date().toLocaleTimeString("en-US", { hour12: false }))} GET ${paths[n++ % 5]} ${g("200")} ${3 + ((n * 7) % 20)}ms\r\n`), 2600)); }
}
export const write = ({ id, data }: any) => { if (data === "\x03") { live.get(id)?.say("^C\r\n"); setTimeout(() => live.get(id)?.exit(130), 500); } };
export const kill = ({ id }: any) => live.get(id)?.exit(130);
export const code = ({ id }: any) => codes.get(id) ?? 0;
