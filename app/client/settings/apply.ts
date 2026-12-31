/** Puts the settings that are pure CSS on the document. Editors and terminals follow `onSettings`. */
import { setBaseFontSize } from "../editor/zoom";
import { RAIL_ICON_SIZE, UI_FONT_SIZE, type Values } from "./schema";

/** A chosen font goes first; the default stack covers a missing one. */
export const fontStack = (family: string) =>
  family ? `"${family.replace(/["\\]/g, "")}", var(--font-code-default)` : "var(--font-code-default)";

export function applyAppearance(values: Values) {
  const root = document.documentElement;
  const data = (name: string, value: string) => (root.dataset[name] = value);
  const css = (name: string, value: string) => root.style.setProperty(name, value);

  data("theme", values["appearance.theme"]);
  data("glow", String(values["appearance.projectGlow"]));
  data("glowMotion", values["appearance.glowMotion"]);
  css("--glow-intensity", String(values["appearance.glowIntensity"] / 100));
  data("smoothSpinner", String(values["terminal.smoothSpinner"]));
  data("lineNumbers", String(values["editor.lineNumbers"]));
  data("activeLine", String(values["editor.highlightActiveLine"]));
  data("gitColors", String(values["git.fileColors"]));

  css("--ui-scale", String(values["appearance.fontSize"] / UI_FONT_SIZE));
  css("--rail-scale", String((values["appearance.fontSize"] / UI_FONT_SIZE) * (values["rail.iconSize"] / RAIL_ICON_SIZE)));
  css("--radius", `${values["appearance.cornerRadius"]}px`);
  css("--font-code", fontStack(values["editor.fontFamily"]));
  setBaseFontSize(values["editor.fontSize"]);
  css("--editor-line-height", String(values["editor.lineHeight"]));
  css("--editor-ligatures", values["editor.fontLigatures"] ? "normal" : "none");
}
