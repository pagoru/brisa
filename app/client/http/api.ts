/** Typed wrappers for app/core/src/http.rs. */
import { invoke } from "@tauri-apps/api/core";
import type { Outgoing, Part } from "./variables";

export type Answer = {
  status: number;
  reason: string;
  version: string;
  url: string;
  headers: [string, string][];
  size: number;
  /** Why the body is not all there. */
  cut: string | null;
};

export type Entry = {
  /** Empty when the response is not kept (`# @no-log`). */
  id: string;
  at: number;
  took: number;
  file: string;
  name: string;
  request: Outgoing;
  response: Answer | null;
  error: string | null;
};

export type Result = { entry: Entry; body: Uint8Array<ArrayBuffer> };

/** A part of a body, written the same way on both sides. */
export type { Part };

/** The entry's length, the entry as JSON, then the body. */
export function unframe(buffer: ArrayBuffer): Result {
  const length = new DataView(buffer).getUint32(0);
  const entry = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Entry;
  return { entry, body: new Uint8Array(buffer, 4 + length) };
}

type Send = { root: string; key: string; file: string; name: string; log: boolean; request: Outgoing };

export const httpSend = (send: Send) => invoke<ArrayBuffer>("http_send", send).then(unframe);
export const httpCancel = (key: string) => invoke<void>("http_cancel", { key });
export const httpHistory = (root: string) => invoke<Entry[]>("http_history", { root });
export const httpLoad = (root: string, id: string) => invoke<ArrayBuffer>("http_load", { root, id }).then(unframe);
export const httpSaveBody = (root: string, id: string, destination: string) =>
  invoke<void>("http_save_body", { root, id, destination });
export const httpClear = (root: string) => invoke<void>("http_clear", { root });
