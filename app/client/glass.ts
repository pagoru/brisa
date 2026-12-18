/** Glass window: a translucent background. See docs/window-glass.md. */

const MAC = navigator.userAgent.includes("Mac");
const LINUX = navigator.userAgent.includes("Linux") && !navigator.userAgent.includes("Android");

export function setWindowGlass(opacity: number) {
  // Only macOS and Linux windows are created transparent.
  if (!MAC && !LINUX) return;
  const root = document.documentElement;
  root.style.setProperty("--glass-opacity", String(opacity));
  if (opacity < 100) root.dataset.glass = "";
  else delete root.dataset.glass;
}
