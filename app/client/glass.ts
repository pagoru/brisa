/** Glass window: translucent background, with the blur behind it where the system can. See docs/window-glass.md. */
import { invoke } from "@tauri-apps/api/core";

const MAC = navigator.userAgent.includes("Mac");
const LINUX = navigator.userAgent.includes("Linux") && !navigator.userAgent.includes("Android");

let blurred: boolean | null = null;

export function setWindowGlass(opacity: number, blur: boolean) {
  // Only macOS and Linux windows are created transparent.
  if (!MAC && !LINUX) return;
  const root = document.documentElement;
  const glass = opacity < 100;
  root.style.setProperty("--glass-opacity", String(opacity));
  if (glass) root.dataset.glass = "";
  else delete root.dataset.glass;
  const want = glass && blur;
  if (MAC && want !== blurred) {
    blurred = want;
    invoke("set_window_blur", { enabled: want }).catch(console.error);
  }
}
