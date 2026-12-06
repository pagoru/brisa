/** The color glow behind the window, one hue per project. The drawing is in app.css. */
import { useEffect } from "react";

/** The same name always gives the same hue (FNV-1a). */
export function projectHue(name: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return (hash >>> 0) % 360;
}

/** Sets the project's color, and rests the animation while another app is in front. */
export function useProjectGlow(name: string) {
  useEffect(() => {
    if (!name) return;
    const page = document.documentElement;
    page.style.setProperty("--project-hue", String(projectHue(name)));
    const rest = () => page.classList.add("resting");
    const wake = () => page.classList.remove("resting");
    window.addEventListener("blur", rest);
    window.addEventListener("focus", wake);
    return () => {
      window.removeEventListener("blur", rest);
      window.removeEventListener("focus", wake);
      wake();
    };
  }, [name]);
}
