// End to end repro of Brisa's preview storage, mirroring chrome.rs (flags, Preferences, raw-socket
// Browser.close) and app/client/preview/persist.ts (restore script, watcher, store file).
// Usage: node --experimental-strip-types scripts/preview-storage-e2e.mjs <chrome> [scenario]
// Scenarios: same-port (default), new-port, wiped-profile, kill, devtools
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { READ, restoreScript, siteKey } from "../app/client/preview/script.ts";

const [chrome, scenario = "same-port"] = process.argv.slice(2);
const data = fs.mkdtempSync(path.join(os.tmpdir(), "brisa-e2e-"));
const profile = path.join(data, "chrome");
const storeFile = path.join(data, "preview-store.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readStore = () => { try { return JSON.parse(fs.readFileSync(storeFile, "utf8")); } catch { return {}; } };

const serve = (port) => new Promise((r) => { const s = http.createServer((_, res) => res.end(process.env.DEFAULTS ? "<script>localStorage.setItem(\"theme\",\"dark\")</script><h1>hi</h1>" : "<h1>hi</h1>")); s.listen(port, "127.0.0.1", () => r(s)); });
const free = async () => { const s = await serve(0); const p = s.address().port; s.close(); return p; };

function keepSessionCookies() {
  const file = path.join(profile, "Default", "Preferences");
  let json = {}; try { json = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  (json.session ??= {}).restore_on_startup = 1;
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(json));
}

async function launch() {
  keepSessionCookies();
  const child = spawn(chrome, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--no-sandbox",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`], { stdio: ["ignore", "ignore", "pipe"] });
  const socket = await new Promise((res, rej) => {
    let buf = ""; child.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (\S+)/); if (m) res(m[1]); });
    child.on("exit", () => rej(new Error("exited " + buf.slice(-200))));
  });
  const ws = new WebSocket(socket); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); wait.get(m.id)?.(m.result ?? m.error); };
  const send = (method, params, sessionId) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  return { child, socket, send };
}

// The same bytes as close_over_socket in chrome.rs.
function closeOverSocket(socket) {
  return new Promise((resolve) => {
    const u = new URL(socket); const c = net.connect(+u.port, u.hostname);
    let head = Buffer.alloc(0);
    c.on("error", () => resolve(false));
    c.write(`GET ${u.pathname} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: YnJpc2EtcHJldmlldy1jbG9zZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    c.on("data", (d) => {
      head = Buffer.concat([head, d]);
      if (!head.includes("\r\n\r\n")) return;
      if (!head.toString().startsWith("HTTP/1.1 101")) return resolve(false);
      const msg = Buffer.from('{"id":1,"method":"Browser.close"}'); const mask = [0x42, 0x72, 0x69, 0x73];
      c.write(Buffer.concat([Buffer.from([0x81, 0x80 | msg.length, ...mask]), Buffer.from(msg.map((b, i) => b ^ mask[i % 4]))]));
      resolve(true);
    });
  });
}

async function session(url, { write, how }) {
  const b = await launch();
  // Like cdp.ts: close the windows that "continue where you left off" reopened.
  const old = (await b.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page");
  const targets = old.length;
  for (const t of old) await b.send("Target.closeTarget", { targetId: t.targetId });
  await sleep(300);
  if (b.child.exitCode !== null) throw new Error("browser exited after closing restored tabs");
  const { targetId } = await b.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (m, p) => b.send(m, p, sessionId);
  await page("Page.addScriptToEvaluateOnNewDocument", { source: restoreScript(readStore(), "/proj") });
  // Same watcher as persist.ts: every 1.5 s, an empty storage removes the entry.
  await page("Page.enable"); // ChromeScreen does this after openPage
  const timer = setInterval(async () => {
    const { result } = await page("Runtime.evaluate", { expression: READ, returnByValue: true }).catch(() => ({}));
    if (typeof result?.value !== "string") return;
    const { origin, items } = JSON.parse(result.value);
    const store = readStore(); const has = Object.keys(items).length > 0;
    for (const k of [origin, siteKey("/proj", new URL(origin).hostname)]) if (has) store[k] = JSON.stringify(items); else delete store[k];
    fs.writeFileSync(storeFile, JSON.stringify(store));
  }, 1500);
  await page("Page.navigate", { url }); await sleep(1000);
  const read = async () => (await page("Runtime.evaluate", { expression: "localStorage.a", returnByValue: true })).result?.value;
  const seen = await read();
  if (process.env.DEBUG) console.log("  debug: origin", (await page("Runtime.evaluate", { expression: "location.origin+\" len=\"+localStorage.length", returnByValue: true })).result?.value, "script:", restoreScript(readStore(), "/proj").slice(0, 120).replace(/\n/g, " "));
  if (write) {
    // Like Devtools' Application panel, not the page itself.
    const origin = new URL(url).origin + "/";
    await page("DOMStorage.enable");
    await page("DOMStorage.setDOMStorageItem", { storageId: { storageKey: origin.replace(/\/$/, "").replace("http://", "http://") + "/", isLocalStorage: true }, key: "a", value: "1" })
      .then((r) => r?.message && console.log("  DOMStorage:", r.message));
    await sleep(3500);
  }
  if (how) {
    clearInterval(timer);
    if (how === "kill") b.child.kill("SIGKILL");
    else console.log("  Browser.close sent:", await closeOverSocket(b.socket));
    await Promise.race([new Promise((r) => b.child.on("exit", r)), sleep(10000)]);
    if (b.child.exitCode === null && b.child.signalCode === null) { console.log("  did not exit"); b.child.kill("SIGKILL"); }
  } else { clearInterval(timer); b.child.kill("SIGKILL"); }
  return { seen, targets };
}

const A = await free(); const s1 = await serve(A);
const B = scenario === "new-port" ? await free() : A;
console.log(`scenario ${scenario}: run 1 on :${A}`);
let r = await session(`http://localhost:${A}/`, { write: true, how: scenario === "kill" ? "kill" : "close" });
console.log("  run 1 saw", r.seen, "| store:", JSON.stringify(readStore()));
if (scenario === "wiped-profile") fs.rmSync(profile, { recursive: true, force: true });
s1.close(); const s2 = B === A ? await serve(A) : await serve(B);
console.log(`  run 2 on :${B}`);
r = await session(`http://localhost:${B}/`, { write: false, how: "close" });
console.log(`  RESULT localStorage.a after reopen: ${r.seen} (restored tabs at start: ${r.targets})`);
s2.close(); fs.rmSync(data, { recursive: true, force: true });
