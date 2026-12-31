/** Keeps the completion model in memory: asks Ollama for a little more time, again and again, while Brisa is open. */
import { keepAi } from "../backend";
import { onSettings, setting } from "../settings/store";

/** Well under the ten minutes each request is good for, also when the timers of a hidden window run late. */
const EVERY = 2 * 60_000;
/** Lets the name of a model be typed before it is loaded. */
const SETTLE = 1000;

export type Kept = { endpoint: string; model: string };

/** Loads what it is told to keep, and renews it until it is told of another one or of none. */
export function keeper(load: (kept: Kept) => Promise<unknown>, every = EVERY, settle = SETTLE) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = "";
  let turn = 0;
  return (kept: Kept | undefined) => {
    const next = kept ? JSON.stringify([kept.endpoint, kept.model]) : "";
    if (next === last) return;
    last = next;
    clearTimeout(timer);
    const mine = ++turn;
    if (!kept) return;
    const renew = async () => {
      // Silent: the card says how Ollama is, and the next turn finds it if it was started meanwhile.
      await load(kept).catch(() => {});
      if (mine === turn) timer = setTimeout(renew, every);
    };
    timer = setTimeout(renew, settle);
  };
}

/** Follows the settings. Returns what stops it; Ollama then frees the memory by itself. */
export function keepModelLoaded() {
  const keep = keeper(({ endpoint, model }) => keepAi(endpoint, model));
  const look = () => {
    const on = setting("ai.completion.enabled") && setting("ai.completion.keepLoaded");
    keep(on ? { endpoint: setting("ai.completion.endpoint"), model: setting("ai.completion.model") } : undefined);
  };
  look();
  const off = onSettings(look);
  return () => {
    off();
    keep(undefined);
  };
}
