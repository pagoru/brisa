/** The text of files opened before, so they show again at once. The editor checks the disk right after. */
import { setting } from "../settings/store";

/** By path, the one used longest ago first. */
const texts = new Map<string, string>();
let size = 0;

export const cachedText = (path: string) => {
  const text = texts.get(path);
  if (text === undefined) return undefined;
  texts.delete(path);
  texts.set(path, text);
  return text;
};

export function forgetText(path: string) {
  size -= texts.get(path)?.length ?? 0;
  texts.delete(path);
}

/** Keeps what the disk holds. The files used longest ago leave when `limit` (in characters) is passed. */
export function keepText(path: string, text: string, limit = setting("files.memory") * 1_000_000) {
  forgetText(path);
  texts.set(path, text);
  size += text.length;
  for (const oldest of texts.keys()) {
    if (size <= limit) break;
    forgetText(oldest);
  }
}
