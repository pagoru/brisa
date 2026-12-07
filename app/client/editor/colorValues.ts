/** Finds color values in a line of code, and writes a picked color back in the same notation. */

export type Found = {
  from: number;
  to: number;
  text: string;
  /** The picker's `#rrggbb`. Missing for color spaces it cannot write back (lab, lch and the like). */
  hex?: string;
  /** Whether text on top of the color should be dark. Missing when the color is mostly see-through. */
  dark?: boolean;
};

export type Kind = "style" | "script" | "other";

export function kindOf(path: string): Kind {
  const extension = path.split(".").pop()!.toLowerCase();
  if (["css", "scss", "sass", "less", "styl", "pcss"].includes(extension)) return "style";
  return /^([mc]?[jt]sx?|jsonc?)$/.test(extension) ? "script" : "other";
}

const NAMES = new Map<string, string>(
  ("aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 " +
    "black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 " +
    "chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff " +
    "darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 " +
    "darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 " +
    "darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f " +
    "darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 " +
    "dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc " +
    "ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 " +
    "honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa " +
    "lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff " +
    "lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 " +
    "lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 " +
    "lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 " +
    "mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 " +
    "mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 " +
    "midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 " +
    "oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa " +
    "palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f " +
    "pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f " +
    "royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee " +
    "sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa " +
    "springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 " +
    "violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32")
    .match(/\S+ \S+/g)!.map((pair) => pair.split(" ") as [string, string]),
);

type Rgb = [number, number, number];

const PATTERN =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b0x[0-9a-f]{6}\b|\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\([^()]*\)|\b[a-z]{3,20}\b/gi;

export function findColors(line: string, kind: Kind): Found[] {
  const found: Found[] = [];
  for (const match of line.matchAll(PATTERN)) {
    const text = match[0];
    const from = match.index;
    const to = from + text.length;
    const before = line.slice(0, from);
    const after = line.slice(to);
    let color: { rgb?: Rgb; alpha: number; light?: number } | null = null;
    if (text[0] === "#") {
      // Anchors, entities and issue numbers are not colors.
      if (/[\w&.#/\\]$|\]\($|href=["']$/.test(before)) continue;
      if (kind === "style" && isSelector(after)) continue;
      if (text.length < 6 && /^#\d+$/.test(text) && !(kind === "style" ? /:[^;{}]*$/ : /[:"'=]\s*$/).test(before)) continue;
      color = parseHex(text.slice(1));
    } else if (text.startsWith("0x") || text.startsWith("0X")) {
      color = parseHex(text.slice(2));
    } else if (text.endsWith(")")) {
      color = parseFunction(text);
    } else {
      const hex = NAMES.get(text.toLowerCase());
      if (hex && isNamedColor(before, after, kind)) color = parseHex(hex);
    }
    if (!color) continue;
    found.push({
      from,
      to,
      text,
      hex: color.rgb && toHex(color.rgb),
      dark: color.alpha < 0.5 ? undefined : (color.light ?? luminance(color.rgb!)) > 0.36,
    });
  }
  return found;
}

/** `#add {` names an element, not a color. */
const isSelector = (after: string) => /^[^;:}{]*\{/.test(after);

/** A word like `red` counts only where it is being used as a color. */
function isNamedColor(before: string, after: string, kind: Kind) {
  if (/[\w\-.#$@]$/.test(before) || /^[\w\-(]/.test(after)) return false;
  if (kind === "style") return /:[^;{}]*$/.test(before) && !isSelector(after);
  // `color: "red"`, `fill="red"`, `border: 1px solid red`. In code the value has to be quoted.
  const value = /(?:color|background|fill|stroke|border|shadow|outline)[\w-]*["']?\s*[:=]\s*\{?([^;{}=:]*)$/i.exec(before)?.[1];
  if (value === undefined) return false;
  return kind === "script" ? /^\s*["'`]/.test(value) : !value.includes(",");
}

function parseHex(digits: string) {
  const full = digits.length < 6 ? [...digits].map((c) => c + c).join("") : digits;
  const byte = (at: number) => parseInt(full.slice(at, at + 2), 16);
  return { rgb: [byte(0), byte(2), byte(4)] as Rgb, alpha: full.length === 8 ? byte(6) / 255 : 1 };
}

const NUMBER = /^(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)(%|deg|rad|turn|grad)?$|^none$/i;

function parseFunction(text: string) {
  const [, name, body] = /^(\w+)\(([^()]*)\)$/.exec(text)!;
  const parts = body.trim().split(/[\s,/]+/);
  if (parts.length < 3 || parts.length > 4 || !parts.every((part) => NUMBER.test(part))) return null;
  const value = (part: string, percentOf: number) =>
    part === "none" ? 0 : part.endsWith("%") ? (parseFloat(part) / 100) * percentOf : parseFloat(part);
  const alpha = parts[3] === undefined ? 1 : value(parts[3], 1);
  const kind = name.toLowerCase();
  if (kind.startsWith("rgb")) return { rgb: parts.slice(0, 3).map((p) => clamp(value(p, 255), 255)) as Rgb, alpha };
  if (kind.startsWith("hsl") || kind === "hwb") {
    const unit = /[a-z]*$/i.exec(parts[0])![0].toLowerCase();
    const turn = { turn: 360, rad: 180 / Math.PI, grad: 0.9 }[unit] ?? 1;
    const hue = ((((parseFloat(parts[0]) || 0) * turn) % 360) + 360) % 360;
    const [a, b] = [parts[1], parts[2]].map((p) => clamp(parseFloat(p) || 0, 100) / 100);
    return { rgb: kind === "hwb" ? fromHwb(hue, a, b) : fromHsl(hue, a, b), alpha };
  }
  // Lightness alone is enough to pick the text color; the browser draws the color itself.
  const lightness = value(parts[0], kind.startsWith("ok") ? 1 : 100) / (kind.startsWith("ok") ? 1 : 100);
  return { alpha, light: lightness ** 3 };
}

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

function fromHsl(hue: number, saturation: number, lightness: number): Rgb {
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const part = saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round((lightness - part) * 255);
  };
  return [channel(0), channel(8), channel(4)];
}

function fromHwb(hue: number, white: number, black: number): Rgb {
  if (white + black >= 1) return Array(3).fill(Math.round((white / (white + black)) * 255)) as Rgb;
  return fromHsl(hue, 1, 0.5).map((c) => Math.round(c * (1 - white - black) + white * 255)) as Rgb;
}

function toHsl([r, g, b]: Rgb) {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const span = max - min;
  const lightness = (max + min) / 2;
  const saturation = span && span / (1 - Math.abs(2 * lightness - 1));
  const hue = !span ? 0 : max === x ? ((y - z) / span + 6) % 6 : max === y ? (z - x) / span + 2 : (x - y) / span + 4;
  return [Math.round(hue * 60), Math.round(saturation * 100), Math.round(lightness * 100)];
}

const toHex = (rgb: Rgb) => "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");

function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `hex` is the picker's `#rrggbb`. Notation, letter case and transparency stay as they were. */
export function rewrite(text: string, hex: string): string {
  const rgb = parseHex(hex.slice(1)).rgb;
  const upper = /[A-F]/.test(text.replace(/^0x/i, "")) && !/[a-f]/.test(text.replace(/^0x/i, ""));
  const cased = (digits: string) => (upper ? digits.toUpperCase() : digits.toLowerCase());
  if (/^0x/i.test(text)) return text.slice(0, 2) + cased(hex.slice(1));
  if (text[0] === "#") {
    const old = text.slice(1);
    const short = old.length < 6;
    const alpha = old.length === 4 ? old[3] + old[3] : old.length === 8 ? old.slice(6) : "";
    let digits = hex.slice(1) + alpha;
    const pairs = digits.match(/../g)!;
    if (short && pairs.every((pair) => pair[0].toLowerCase() === pair[1].toLowerCase())) {
      digits = pairs.map((pair) => pair[0]).join("");
    }
    return "#" + cased(digits);
  }
  const call = /^(rgba?|hsla?|hwb)\((.*)\)$/i.exec(text);
  if (!call) return hex;
  const [, name, body] = call;
  const kind = name.toLowerCase();
  let values: (string | number)[] = rgb;
  if (kind.startsWith("hsl")) {
    const [h, s, l] = toHsl(rgb);
    values = [h, `${s}%`, `${l}%`];
  } else if (kind === "hwb") {
    const percent = (n: number) => `${Math.round((n / 255) * 100)}%`;
    values = [toHsl(rgb)[0], percent(Math.min(...rgb)), percent(255 - Math.max(...rgb))];
  }
  let index = 0;
  return `${name}(${body.replace(/[^\s,/]+/g, (part) => (index < 3 ? String(values[index++]) : part))})`;
}
