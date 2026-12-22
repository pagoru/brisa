/** What the headers of Brisa's windows share: the window buttons and the full screen state. */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { icons } from "./icons";

/** macOS keeps its own traffic lights; other systems get these. */
export function WindowControls() {
  const appWindow = getCurrentWindow();
  return (
    <>
      <button title="Minimize" onClick={() => appWindow.minimize()}>{icons.minimize}</button>
      <button title="Maximize" onClick={() => appWindow.toggleMaximize()}>{icons.maximize}</button>
      <button title="Close" onClick={() => appWindow.close()}>{icons.close}</button>
    </>
  );
}

export function useFullscreen() {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const appWindow = getCurrentWindow();
    const check = () => appWindow.isFullscreen().then(setFullscreen);
    check();
    const unlisten = appWindow.onResized(check);
    return () => void unlisten.then((off) => off());
  }, []);
  return fullscreen;
}
