import { sorted } from "./order";

/** The monospace fonts offered in the picker: those of this list that the web view can draw. */
const CANDIDATES = [
  "Monaco", "Menlo", "SF Mono", "JetBrains Mono", "Fira Code", "Source Code Pro", "Cascadia Code", "Hack",
  "IBM Plex Mono", "Inconsolata", "Iosevka", "Roboto Mono", "Ubuntu Mono", "DejaVu Sans Mono", "Consolas",
  "Courier New", "Andale Mono", "PT Mono",
];

/** A font is there if text measures differently with it than with the fallback alone. */
function installed(family: string) {
  const context = document.createElement("canvas").getContext("2d")!;
  const width = (font: string) => {
    context.font = `32px ${font}`;
    return context.measureText("mmmmmmmmmmlli10O").width;
  };
  return ["serif", "sans-serif"].some((fallback) => width(`"${family}", ${fallback}`) !== width(fallback));
}

let found: string[] | undefined;
export const monospaceFonts = () => (found ??= sorted(CANDIDATES.filter(installed), (name) => name));
