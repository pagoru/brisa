import { setting } from "../settings/store";

/** Setting `debug.previewFrames`: the last events of the Preview, to see what Chrome sends and what the canvas shows. */
const lines: string[] = [];
const start = performance.now();

export const frameLogOn = () => setting("debug.previewFrames");

export function frameLog(text: string) {
  if (!frameLogOn()) return;
  lines.push(`${((performance.now() - start) / 1000).toFixed(3)}s ${text}`);
  if (lines.length > 400) lines.splice(0, lines.length - 400);
}

export const frameLogLines = () => lines.slice();
export const frameLogClear = () => void (lines.length = 0);
