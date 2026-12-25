/**
 * Owns the DevTools socket in a Web Worker (Settings > Preview > Preview socket in a worker), so reading frames never
 * runs on the window's thread: the worker parses, decodes base64 and PNG, and hands over a ready bitmap.
 */
const ctx = self as unknown as { postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };

let socket: WebSocket | undefined;
const lastFrame = new Map<string, string>();
let issued = 0;
let shown = 0;

ctx.onmessage = ({ data }) => {
  if (data.type === "open") {
    socket = new WebSocket(data.url);
    socket.onopen = () => ctx.postMessage({ type: "open" });
    socket.onerror = () => ctx.postMessage({ type: "error" });
    socket.onclose = () => ctx.postMessage({ type: "close" });
    socket.onmessage = async ({ data: text }) => {
      const message = JSON.parse(text);
      if (message.method !== "Page.screencastFrame") return ctx.postMessage({ type: "message", message });
      const { data: base64, ...params } = message.params;
      const session = message.sessionId ?? "";
      const same = lastFrame.get(session) === base64;
      lastFrame.set(session, base64);
      if (same) return ctx.postMessage({ type: "frame", sessionId: session, params, same });
      const order = ++issued;
      const raw = atob(base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" })).catch(() => undefined);
      // A newer picture was already handed over: this one is stale.
      if (!bitmap || order < shown) {
        bitmap?.close();
        return ctx.postMessage({ type: "frame", sessionId: session, params, same: true });
      }
      shown = order;
      ctx.postMessage({ type: "frame", sessionId: session, params, same, bitmap }, [bitmap]);
    };
  } else if (data.type === "send") socket?.send(data.text);
};
