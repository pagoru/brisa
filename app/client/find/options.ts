import { K, isMod } from "../keys";
/** The three switches of both searches, with WebStorm's keys (⌥⌘ plus a letter). */
export type Options = { caseSensitive: boolean; wholeWord: boolean; regexp: boolean };

export const switches: { name: keyof Options; label: string; title: string; code: string }[] = [
  { name: "caseSensitive", label: "Cc", title: K("Match case (⌥⌘C)"), code: "KeyC" },
  { name: "wholeWord", label: "W", title: K("Whole words (⌥⌘W)"), code: "KeyW" },
  { name: "regexp", label: ".*", title: K("Regular expression (⌥⌘X)"), code: "KeyX" },
];

/** The switch a key press toggles, if any. */
export const switchFor = (e: { metaKey: boolean; ctrlKey: boolean; altKey: boolean; code: string }) =>
  isMod(e) && e.altKey ? switches.find((s) => s.code === e.code)?.name : undefined;
