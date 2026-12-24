/**
 * Linux draws no window frame, so the window itself is transparent and the page rounds its own
 * corners (the `round` class on <html>, see app.css). Maximized and full screen windows stay square.
 *
 * On GTK the resize event can come before the window state changes, so `isFullscreen()` and
 * `isMaximized()` still give the old answer. The state is checked again once the window settles,
 * and a window that fills its monitor counts as full screen too.
 */
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";

export const LINUX = navigator.userAgent.includes("Linux") && !navigator.userAgent.includes("Android");

/** Delays (ms) after a resize at which the window state is read again. */
const SETTLE = [0, 120, 400, 1000];

export function watchRoundedWindow() {
  if (!LINUX) return;
  const appWindow = getCurrentWindow();
  const root = document.documentElement;
  // For what WebKitGTK needs in every window, square ones too (scrollbars.css).
  root.classList.add("linux");
  // Square only when the window says so: until then a transparent window with a square page
  // shows black corners (seen right after a restart).
  root.classList.add("round");
  let run = 0;
  const check = async (id: number) => {
    const [maximized, fullscreen, size, monitor] = await Promise.all([
      appWindow.isMaximized(),
      appWindow.isFullscreen(),
      appWindow.innerSize(),
      currentMonitor().catch(() => null),
    ]);
    if (id !== run) return;
    const fills = !!monitor && size.width >= monitor.size.width && size.height >= monitor.size.height;
    const round = !maximized && !fullscreen && !fills;
    root.classList.toggle("round", round);
  };
  let timers: number[] = [];
  const schedule = () => {
    const id = ++run;
    for (const t of timers) clearTimeout(t);
    timers = SETTLE.map((ms) => setTimeout(() => void check(id).catch(() => {}), ms));
  };
  schedule();
  void appWindow.onResized(schedule);
  void appWindow.onScaleChanged(schedule);
  void appWindow.onFocusChanged(schedule);
  window.addEventListener("resize", schedule);
}
