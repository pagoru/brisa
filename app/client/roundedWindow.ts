/**
 * Linux draws no window frame, so the window itself is transparent and the page rounds its own
 * corners (the `round` class on <html>, see app.css). Maximized and full screen windows stay square.
 */
import { getCurrentWindow } from "@tauri-apps/api/window";

export const LINUX = navigator.userAgent.includes("Linux") && !navigator.userAgent.includes("Android");

export function watchRoundedWindow() {
  if (!LINUX) return;
  const appWindow = getCurrentWindow();
  const check = async () => {
    const [maximized, fullscreen] = await Promise.all([appWindow.isMaximized(), appWindow.isFullscreen()]);
    document.documentElement.classList.toggle("round", !maximized && !fullscreen);
  };
  void check();
  void appWindow.onResized(() => void check());
}
