/** The color glow behind the window, tones of one color per project. The drawing is in app.css. */
import { useEffect, type CSSProperties } from "react";

/** The same name always gives the same number (FNV-1a). */
function hash(name: string) {
  let value = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) value = Math.imul(value ^ name.charCodeAt(i), 0x01000193);
  return value >>> 0;
}

/**
 * Tones of one color: each blob leans a little away from the project's hue, and is a bit
 * lighter, darker or softer. `turn` is a share of the `appearance.glowSpread` range.
 */
const TONES = [
  { turn: 0, lift: 0, saturation: 1 },
  { turn: 1, lift: 0.12, saturation: 0.85 },
  { turn: -1, lift: -0.1, saturation: 1.1 },
  { turn: 0.5, lift: 0.07, saturation: 0.65 },
];

/** How far, in degrees, the hues may lean from the project's own. */
const SPREADS = { narrow: 30, medium: 60, wide: 120 };

export type Spread = keyof typeof SPREADS;

/** Four tones around the project's hue, the first of which also colors its badge. */
export function projectPalette(name: string, spread: Spread = "narrow") {
  const base = hash(name) % 360;
  return TONES.map(({ turn, ...tone }) => ({ ...tone, hue: (base + turn * SPREADS[spread] + 360) % 360 }));
}

/** The project's tones as CSS variables, for a card outside the window glow (--tone-1 to --tone-4 are hues). */
export function projectTint(name: string, colors: number, spread: Spread) {
  const palette = projectPalette(name, spread);
  const tint: Record<string, string> = {};
  palette.forEach((_, i) => (tint[`--tone-${i + 1}`] = String(palette[i % colors].hue)));
  return tint as CSSProperties;
}

/** Window area, in CSS pixels, above which the glow holds still (about 1920 x 1200). */
const LARGE = 2_300_000;

/** Sets the project's colors, and rests the animation while another app is in front. */
export function useProjectGlow(name: string, colors: number, spread: Spread) {
  useEffect(() => {
    if (!name) return;
    const page = document.documentElement;
    const palette = projectPalette(name, spread);
    page.style.setProperty("--project-hue", String(palette[0].hue));
    // With fewer colors than blobs, the colors repeat.
    palette.forEach((_, i) => {
      const { hue, lift, saturation } = palette[i % colors];
      page.style.setProperty(`--glow-hue-${i + 1}`, String(hue));
      page.style.setProperty(`--glow-lift-${i + 1}`, String(lift));
      page.style.setProperty(`--glow-saturation-${i + 1}`, String(saturation));
    });
  }, [name, colors, spread]);

  // A big window (full screen) has too many pixels to move on every step: the colors stay where they are.
  useEffect(() => {
    const page = document.documentElement;
    const size = () => page.classList.toggle("glow-large", window.innerWidth * window.innerHeight > LARGE);
    size();
    window.addEventListener("resize", size);
    return () => {
      window.removeEventListener("resize", size);
      page.classList.remove("glow-large");
    };
  }, []);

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
