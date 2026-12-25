/** The DevTools protocol of the preview browser: one socket, one session per screen. */
import { invoke } from "../invoke";
import { onSettings, setting } from "../settings/store";
import type { Part } from "./changed";
import { shots } from "./shots";
import { loadSnapshots, restoreCookies, restoreScript, seen, status, watchCookies, watchStorage } from "./persist";

// deno-lint-ignore no-explicit-any
type Data = any;
export type Send = (method: string, params?: object) => Promise<Data>;
export type Page = {
  id: string;
  send: Send;
  /** An exact PNG of the page, in base64. Fails while a size change waits. */
  shoot: () => Promise<{ data: string }>;
  /** The same of one part, in CSS pixels from the top left of the whole page, not of what is in sight. */
  shootPart: (part: Part) => Promise<{ data: string }>;
  /** Everything that sets the page's size goes through here: during a screenshot Chrome would undo it. */
  resize: (apply: () => void) => void;
  close: () => void;
};

type Browser = { send: (method: string, params?: object, session?: string) => Promise<Data>; events: Map<string, (method: string, params: Data) => void> };

let browser: Promise<Browser> | undefined;
/** Targets of the preview screens. */
const ours = new Set<string>();
/** Puts each open screen's restore script up to date with the origins already restored. */
const refreshers = new Set<() => Promise<void>>();

/** Same as `connect`, with the socket in a worker. Screencast frames arrive decoded: `params.bitmap`, and `params.same` when unchanged. */
function connectInWorker(url: string): Promise<Browser> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./cdpWorker.ts", import.meta.url), { type: "module" });
    const waiting = new Map<number, [(result: Data) => void, (error: Error) => void]>();
    const events: Browser["events"] = new Map();
    let last = 0;
    let open = false;
    worker.onerror = () => reject(new Error("Cannot connect to Chrome"));
    worker.onmessage = ({ data }) => {
      if (data.type === "open") {
        open = true;
        resolve({
          events,
          send: (method, params, sessionId) =>
            new Promise((done, failed) => {
              if (!open) return failed(new Error("Chrome closed"));
              waiting.set(++last, [done, failed]);
              worker.postMessage({ type: "send", text: JSON.stringify({ id: last, method, params, sessionId }) });
            }),
        });
      } else if (data.type === "error") reject(new Error("Cannot connect to Chrome"));
      else if (data.type === "close") {
        open = false;
        browser = undefined;
        worker.terminate();
        for (const [, failed] of waiting.values()) failed(new Error("Chrome closed"));
        for (const event of events.values()) event("closed", {});
      } else if (data.type === "frame") {
        events.get(data.sessionId)?.("Page.screencastFrame", { ...data.params, bitmap: data.bitmap, same: data.same });
      } else {
        const message = data.message;
        if (message.id === undefined) return events.get(message.sessionId ?? "")?.(message.method, message.params);
        const [done, failed] = waiting.get(message.id) ?? [];
        waiting.delete(message.id);
        if (message.error) failed?.(new Error(message.error.message));
        else done?.(message.result);
      }
    };
    worker.postMessage({ type: "open", url });
  });
}

function connect(url: string): Promise<Browser> {
  if (setting("preview.worker")) return connectInWorker(url);
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const waiting = new Map<number, [(result: Data) => void, (error: Error) => void]>();
    const events: Browser["events"] = new Map();
    let last = 0;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id === undefined) return events.get(message.sessionId ?? "")?.(message.method, message.params);
      const [done, failed] = waiting.get(message.id) ?? [];
      waiting.delete(message.id);
      if (message.error) failed?.(new Error(message.error.message));
      else done?.(message.result);
    };
    socket.onerror = () => reject(new Error("Cannot connect to Chrome"));
    socket.onclose = () => {
      browser = undefined;
      for (const [, failed] of waiting.values()) failed(new Error("Chrome closed"));
      for (const event of events.values()) event("closed", {});
    };
    socket.onopen = () =>
      resolve({
        events,
        send: (method, params, sessionId) =>
          new Promise((done, failed) => {
            if (socket.readyState !== WebSocket.OPEN) return failed(new Error("Chrome closed"));
            waiting.set(++last, [done, failed]);
            socket.send(JSON.stringify({ id: last, method, params, sessionId }));
          }),
      });
  });
}

/** Starts the browser if needed. */
function chrome(): Promise<Browser> {
  browser ??= invoke<string | null>("chrome_start", { acceleration: setting("preview.hardwareAcceleration") }).then((url) => {
    if (!url) throw new Error("Install Google Chrome, Chromium or Edge to preview pages, then reload");
    return connect(url).then(async (it) => {
      seen.clear();
      // Chrome may have lost what it had not written yet (a hard kill): put our copy back.
      await restoreCookies(await loadSnapshots(), it.send);
      // "Continue where you left off" (needed for session cookies) also reopens last run's windows.
      // They run no restore script, so an app in one could write its defaults first. Close them.
      const { targetInfos } = await it.send("Target.getTargets").catch(() => ({ targetInfos: [] }));
      for (const { targetId, type } of targetInfos) if (type === "page") void it.send("Target.closeTarget", { targetId }).catch(() => {});
      const stop = watchCookies(it.send);
      // A page opened by another (window.open, target=_blank) goes to the system browser instead.
      await it.send("Target.setDiscoverTargets", { discover: true }).catch(() => {});
      it.events.set("", (method, params) => {
        if (method === "closed") return stop();
        const info = params?.targetInfo;
        if (method === "Target.targetCreated" && info?.type === "page" && info.openerId && ours.has(info.openerId)) {
          void it.send("Target.closeTarget", { targetId: info.targetId }).catch(() => {});
        }
      });
      return it;
    });
  }).catch((error) => {
    browser = undefined;
    throw error;
  });
  return browser;
}

// A changed setting restarts the browser: its pages close and the screens open new ones.
let acceleration = setting("preview.hardwareAcceleration");
onSettings(() => {
  const next = setting("preview.hardwareAcceleration");
  if (next === acceleration) return;
  acceleration = next;
  if (browser) void invoke("chrome_start", { acceleration: next }).catch(() => {});
});

// Turning the preview off stops the browser. The next preview starts it again.
let enabled = setting("preview.enabled");
onSettings(() => {
  const next = setting("preview.enabled");
  if (next === enabled) return;
  enabled = next;
  if (!next && browser) void invoke("chrome_stop").catch(() => {});
});

/** Whether Chrome draws with the GPU. Unknown (`undefined`) when it cannot say. */
export async function usesGpu(): Promise<boolean | undefined> {
  try {
    const { gpu } = await (await chrome()).send("SystemInfo.getInfo");
    const status = gpu?.featureStatus ?? {};
    const software = /swiftshader|software|llvmpipe/i.test(JSON.stringify(gpu?.devices ?? []) + (gpu?.auxAttributes?.glRenderer ?? ""));
    return status.gpu_compositing === "enabled" && !software;
  } catch {
    return undefined;
  }
}

/** `scope` is the project, so a dev server that comes back on another port finds its storage. */
export async function openPage(onEvent: (method: string, params: Data) => void, scope = ""): Promise<Page> {
  const it = await chrome();
  // A window each: Chrome does not draw tabs that are behind others.
  const { targetId } = await it.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await it.send("Target.attachToTarget", { targetId, flatten: true });
  ours.add(targetId);
  it.events.set(sessionId, onEvent);
  const send: Send = (method, params) => it.send(method, params, sessionId);
  // The script restores an origin once per browser run: after that, what the page holds is the truth.
  let script: string | undefined;
  const refresh = async () => {
    const source = restoreScript(await loadSnapshots(), scope, [...seen]);
    const added = await send("Page.addScriptToEvaluateOnNewDocument", { source }).catch(() => undefined);
    if (script) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script }).catch(() => {});
    script = added?.identifier;
  };
  await refresh();
  refreshers.add(refresh);
  const stopWatching = watchStorage(send, scope, () => void Promise.all([...refreshers].map((it) => it())));
  return {
    id: targetId,
    send,
    ...shots(() => send("Page.captureScreenshot", { format: "png" }), (part: Part) =>
      send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip: { ...part, scale: 1 } })),
    close: () => {
      stopWatching();
      refreshers.delete(refresh);
      ours.delete(targetId);
      it.events.delete(sessionId);
      void it.send("Target.closeTarget", { targetId }).catch(() => {});
    },
  };
}

/** What Settings > Preview shows about where pages and their storage live. */
export async function storageDebug(): Promise<string[]> {
  const lines: string[] = [];
  try {
    const it = await chrome();
    const [{ targetInfos }, { browserContextIds }] = await Promise.all([it.send("Target.getTargets"), it.send("Target.getBrowserContexts")]);
    const pages = targetInfos.filter((t: Data) => t.type === "page" && t.url.startsWith("http"));
    const isolated = pages.filter((t: Data) => browserContextIds.includes(t.browserContextId)).length;
    lines.push(`Context: ${isolated ? `${isolated} page(s) in an isolated context (storage not kept)` : "default context (kept on disk)"}; ${pages.length} page(s) open`);
  } catch (error) {
    lines.push(`Context: unknown (${String((error as Error).message ?? error)})`);
  }
  const at = (time: number) => (time ? new Date(time).toLocaleTimeString() : "never");
  lines.push(`Saved this run: ${status.saves} write(s), last ${at(status.lastSave)}${status.lastOrigin ? `, origin ${status.lastOrigin}` : ""}`);
  if (status.lastError) lines.push(`Last save error: ${status.lastError}`);
  return lines;
}
