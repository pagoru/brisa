// Reproduces the preview browser's storage across launches, the way chrome.rs starts it.
// Usage: node scripts/preview-storage-repro.mjs <chrome> <TERM|KILL|NONE> [extra chrome flags...]
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [chrome, how = "TERM", ...extra] = process.argv.slice(2);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "brisa-repro-"));
const server = http.createServer((_, r) => r.end("<h1>hi</h1>"));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

async function launch() {
  const child = spawn(chrome, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--no-sandbox",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...extra], { stdio: ["ignore", "ignore", "pipe"] });
  const socket = await new Promise((res, rej) => {
    let buf = "";
    child.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (\S+)/); if (m) res(m[1]); });
    child.on("exit", () => rej(new Error("chrome exited: " + buf.slice(-300))));
  });
  const ws = new WebSocket(socket);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); wait.get(m.id)?.(m.result ?? m.error); };
  const send = (method, params, sessionId) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  return { child, ws, send };
}
async function page(b) {
  const { targetId } = await b.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true });
  await b.send("Page.navigate", { url }, sessionId);
  await new Promise((r) => setTimeout(r, 800));
  return (expression) => b.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId).then((r) => r.result?.value);
}

let b = await launch();
let run = await page(b);
await run(`localStorage.a = "1"; document.cookie = "s=1"; "set"`);
await new Promise((r) => setTimeout(r, 500));
console.log("before:", await run("localStorage.a"));
if (how === "NONE") { b.ws.close(); } else {
  if (how === "CLOSE") await b.send("Browser.close"); else b.child.kill(how === "KILL" ? "SIGKILL" : "SIGTERM");
  await new Promise((r) => b.child.on("exit", r));
}
b = await launch();
run = await page(b);
console.log(`after ${how}:`, await run("localStorage.a"), "cookie:", await run("document.cookie"));
b.child.kill("SIGKILL");
server.close();
fs.rmSync(profile, { recursive: true, force: true });
