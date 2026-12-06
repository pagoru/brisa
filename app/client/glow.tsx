/** The color glow behind the window, a palette per project. The drawing is in app.css. */
import { useEffect } from "react";

/** The same name always gives the same number (FNV-1a). */
function hash(name: string) {
  let value = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) value = Math.imul(value ^ name.charCodeAt(i), 0x01000193);
  return value >>> 0;
}

/** Hue steps from the project's own color: all far enough apart to read as separate colors. */
const SCHEMES = [
  [0, 90, 180, 270], // quarters
  [0, -90, 90, 180], // quarters, the other way round
  [0, 140, -80, 70], // split opposites
  [0, 120, 240, 60], // thirds
];

/** The `appearance.glowSpread` setting, when it overrides the project's own scheme. */
const SPREADS = {
  close: [0, 25, -25, 50],
  wide: [0, 120, 240, 180],
};

export type Spread = "auto" | keyof typeof SPREADS;

/** Four hues; the first is the project's color, also used by its badge. */
export function projectPalette(name: string, spread: Spread = "auto") {
  const value = hash(name);
  const base = value % 360;
  const steps = spread === "auto" ? SCHEMES[(value >>> 16) % SCHEMES.length] : SPREADS[spread];
  return steps.map((step) => (base + step + 360) % 360);
}

/** Sets the project's colors, and rests the animation while another app is in front. */
export function useProjectGlow(name: string, colors: number, spread: Spread) {
  useEffect(() => {
    if (!name) return;
    const page = document.documentElement;
    const palette = projectPalette(name, spread);
    page.style.setProperty("--project-hue", String(palette[0]));
    // With fewer colors than blobs, the colors repeat.
    palette.forEach((_, i) => page.style.setProperty(`--glow-hue-${i + 1}`, String(palette[i % colors])));
  }, [name, colors, spread]);

  useEffect(() => {
    if (!name) return;
    const page = document.documentElement;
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

/** One soft blob per color. They only move, so nothing is repainted. */
export const Glow = () => (
  <div className="glow" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </div>
);
