/** Saved views. Global ones are in `views.json` beside the settings; project ones in its workspace. */
import { useEffect, useState } from "react";
import { viewsRead, viewsWrite } from "../backend";
import type { Grid } from "./layout";

export type View = { id: string; name: string; icon: string; grid: Grid };

const CHANGED = "brisa:views";

const read = async (): Promise<View[]> => {
  const text = await viewsRead();
  return text ? JSON.parse(text).views : [];
};

/** Reads again before writing, so a view saved in another window is not lost. */
export async function changeGlobal(change: (views: View[]) => View[]) {
  await viewsWrite(JSON.stringify({ version: 1, views: change(await read()) }, null, 2));
  window.dispatchEvent(new Event(CHANGED));
}

export function useGlobalViews(onError: (e: string) => void) {
  const [views, setViews] = useState<View[]>([]);
  useEffect(() => {
    const load = () => read().then(setViews, (e) => onError(`views.json: ${e}`));
    load();
    window.addEventListener(CHANGED, load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener(CHANGED, load);
      window.removeEventListener("focus", load);
    };
  }, []);
  return views;
}
