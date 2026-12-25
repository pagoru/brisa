/** Keeps remote branches fresh: `git fetch --all --prune` on opening, then every few minutes. */
import { useEffect } from "react";
import { onSettings, setting } from "../settings/store";
import { isOn } from "../plugins/store";
import * as git from "./api";
import { isTyping, whenQuiet } from "../typing";
import { changed } from "./repo";

export function useAutoFetch(root: string) {
  useEffect(() => {
    let timer: number | undefined;
    let minutes = -1;
    let busy = false;
    const run = () => {
      if (busy) return;
      // Not in the middle of typing: the fetch waits for a pause.
      if (isTyping()) return whenQuiet(`fetch:${root}`, run);
      busy = true;
      // The core skips a folder without a repository. A failure is listed in Background Tasks, with no dialog.
      git.fetch(root, true).then(() => changed(root, true), () => {}).finally(() => (busy = false));
    };
    const schedule = () => {
      const next = isOn("git") ? setting("git.autoFetchMinutes") : 0;
      if (next === minutes) return;
      const turnedOn = next > 0 && minutes <= 0;
      minutes = next;
      clearInterval(timer);
      if (turnedOn) run();
      if (next > 0) timer = window.setInterval(run, next * 60_000);
    };
    schedule();
    const off = onSettings(schedule);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [root]);
}
