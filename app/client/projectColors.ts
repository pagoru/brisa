/** Conversions between a picked `#rrggbb` and the tones the project glow is drawn with. No UI. */

/** What the glow needs of a color: its hue, and how it differs from the base lightness and chroma. */
export type Tone = { hue: number; lift: number; saturation: number };

/** Most colors one project can have: the glow has four blobs. */
export const MOST = 4;

export const isHex = (text: unknown): text is string => typeof text === "string" && /^#[0-9a-f]{6}$/i.test(text);

/** The dark theme's --glow-lightness and --glow-chroma (tokens.css). */
const LIGHTNESS = 0.6;
const CHROMA = 0.16;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Very dark and very light colors are pulled in, so the header stays readable on them. */
export function toneOf(hex: string): Tone {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
    lift: Math.min(0.25, Math.max(-0.25, lightness - LIGHTNESS)),
    saturation: Math.min(1.6, Math.hypot(x, y) / CHROMA),
  };
}

/** The tone as a color for the picker. */
export function hexOf({ hue, lift, saturation }: Tone): string {
  const angle = (hue * Math.PI) / 180;
  const [lightness, x, y] = [LIGHTNESS + lift, CHROMA * saturation * Math.cos(angle), CHROMA * saturation * Math.sin(angle)];
  const l = (lightness + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const m = (lightness - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const s = (lightness - 0.0894841775 * x - 1.291485548 * y) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255).toString(16).padStart(2, "0")).join("");
}
