import { frameBlob } from "./frame.ts";

Deno.test("a frame decodes to its bytes without fetch", async () => {
  const blob = frameBlob("png", btoa("\x89PNG\r\n"));
  if (blob.type !== "image/png") throw new Error(blob.type);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length !== 6 || bytes[0] !== 0x89 || bytes[1] !== 0x50) throw new Error(String(bytes));
});

Deno.test("the app's CSP does not allow fetching data: URLs", async () => {
  const conf = await Deno.readTextFile(new URL("../../core/tauri.conf.json", import.meta.url));
  const connect = /connect-src ([^"]*)/.exec(conf)?.[1] ?? "";
  if (connect.includes("data:")) return;
  const source = await Deno.readTextFile(new URL("../../../plugins/brisa/preview/src/ChromeScreen.tsx", import.meta.url));
  if (/fetch\(`?["']?data:/.test(source)) throw new Error("ChromeScreen fetches a data: URL, which the CSP blocks");
});
