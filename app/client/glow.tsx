/** The color glow behind the window, tones of one color per project. The drawing is in app.css. */
import { useEffect, type CSSProperties } from "react";
import { toneOf, type Tone } from "./projectColors";
import { inUse, onUse } from "./inUse";
import { alignAll } from "./pace";
import type { Values } from "./settings/schema";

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
const SPREADS: Record<Values["appearance.glowSpread"], number> = { narrow: 30, medium: 60, wide: 120 };

type Glowing = Pick<Values, "appearance.glowColors" | "appearance.glowSpread" | "appearance.projectColors">;

/** The colors chosen for the project in Settings, by its folder name. */
export const ownColors = (name: string, values: Glowing): string[] | undefined => {
  const all = values["appearance.projectColors"];
  return Object.hasOwn(all, name) ? all[name] : undefined;
};

/** The project's own tones, one per color: the chosen ones, or some around the hue of its name. */
export function projectTones(name: string, values: Glowing): Tone[] {
  const own = ownColors(name, values);
  if (own) return own.map(toneOf);
  const base = hash(name) % 360;
  const spread = SPREADS[values["appearance.glowSpread"]];
  return TONES.slice(0, values["appearance.glowColors"]).map(({ turn, ...tone }) => ({ ...tone, hue: (base + turn * spread + 360) % 360 }));
}

/** One tone per blob. With fewer colors than blobs, the colors repeat. */
const projectPalette = (name: string, values: Glowing) => {
  const tones = projectTones(name, values);
  return TONES.map((_, i) => tones[i % tones.length]);
};

/** The project's tones as CSS variables, for its badge and card: --tone-1 to --tone-4 are a chroma and a hue. */
export function projectTint(name: string, values: Glowing) {
  const own = !!ownColors(name, values);
  const tint: Record<string, string> = {};
  // Name colors are all as vivid; a chosen gray stays gray.
  projectPalette(name, values).forEach(({ hue, saturation }, i) => {
    tint[`--tone-${i + 1}`] = `${own ? 0.14 * Math.min(1, saturation) : 0.14} ${hue}`;
  });
  return tint as CSSProperties;
}

/**
 * Window area, in CSS pixels, above which the glow holds still (about 1920 x 1200): a big window (full screen)
 * has too many pixels to move on every step.
 */
const LARGE = 2_300_000;

/** Where each blob was when it was held. */
const held = new WeakMap<HTMLElement, CSSNumberish | null>();
let unfocused = false;

/**
 * Holds the blobs where they are while the mouse or the keyboard is in use, another app is in front or the window
 * is big, and lets them go on from there. Pausing the animation is not enough: the web view then still mixes the four of them into every redraw,
 * which costs more than all the rest of the window. Held, they are part of one picture with it.
 */
function settle() {
  const hold = inUse() || unfocused || window.innerWidth * window.innerHeight > LARGE;
  for (const blob of document.querySelectorAll<HTMLElement>(".glow i")) {
    if (hold === held.has(blob)) continue;
    if (hold) {
      const [drift] = blob.getAnimations();
      if (!drift) continue;
      held.set(blob, drift.currentTime);
      const { transform } = getComputedStyle(blob);
      Object.assign(blob.style, { transform, animation: "none", willChange: "auto" });
    } else {
      Object.assign(blob.style, { transform: "", animation: "", willChange: "" });
      const [drift] = blob.getAnimations();
      if (drift) drift.currentTime = held.get(blob) ?? 0;
      held.delete(blob);
    }
  }
}

/** Sets the project's colors, and holds the glow still when moving it is not worth its cost. */
export function useProjectGlow(name: string, values: Glowing) {
  const colors = values["appearance.glowColors"];
  const spread = values["appearance.glowSpread"];
  const own = ownColors(name, values)?.join();
  useEffect(() => {
    if (!name) return;
    const page = document.documentElement;
    const palette = projectPalette(name, values);
    page.style.setProperty("--project-hue", String(palette[0].hue));
    palette.forEach(({ hue, lift, saturation }, i) => {
      page.style.setProperty(`--glow-hue-${i + 1}`, String(hue));
      page.style.setProperty(`--glow-lift-${i + 1}`, String(lift));
      page.style.setProperty(`--glow-saturation-${i + 1}`, String(saturation));
    });
    for (const [key, value] of Object.entries(projectTint(name, values))) page.style.setProperty(key, value);
  }, [name, colors, spread, own]);

  useEffect(() => {
    if (!name) return;
    const rest = () => {
      unfocused = true;
      settle();
    };
    const wake = () => {
      unfocused = false;
      settle();
    };
    settle();
    // What this project shows was paused while another one was in front.
    alignAll();
    const offUse = onUse(settle);
    window.addEventListener("resize", settle);
    window.addEventListener("blur", rest);
    window.addEventListener("focus", wake);
    return () => {
      offUse();
      window.removeEventListener("resize", settle);
      window.removeEventListener("blur", rest);
      window.removeEventListener("focus", wake);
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
