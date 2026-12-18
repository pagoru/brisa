/** Glass window: translucent background, with the blur behind it where the system can. See docs/window-glass.md. */
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const MAC = navigator.userAgent.includes("Mac");
const LINUX = navigator.userAgent.includes("Linux") && !navigator.userAgent.includes("Android");

let blurred: boolean | null = null;
let watching = false;

const ask = (enabled: boolean) => invoke("set_window_blur", { enabled }).catch(console.error);

export function setWindowGlass(opacity: number, blur: boolean) {
  // Only macOS and Linux windows are created transparent.
  if (!MAC && !LINUX) return;
  const root = document.documentElement;
  const glass = opacity < 100;
  root.style.setProperty("--glass-opacity", String(opacity));
  if (glass) root.dataset.glass = "";
  else delete root.dataset.glass;
  const want = glass && blur;
  if (want === blurred) return;
  blurred = want;
  void ask(want);
  // Linux: GTK makes a new surface when the window is hidden and shown, and it has none before the
  // first show. Asking again on focus is cheap; the other side skips a surface it already set.
  if (LINUX && !watching) {
    watching = true;
    void getCurrentWindow().onFocusChanged(() => void ask(blurred === true));
  }
}
