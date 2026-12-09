/** Primary shortcut modifier: ⌘ on macOS, Ctrl on Linux and Windows. */
export const MAC = navigator.platform.startsWith("Mac") || navigator.userAgent.includes("Mac");

type Mods = { metaKey: boolean; ctrlKey: boolean };
export const isMod = (e: Mods) => (MAC ? e.metaKey : e.ctrlKey);

/**
 * Writes shortcuts for the running system. Text is written with macOS symbols (⇧⌘N);
 * Linux and Windows get the words instead (Ctrl+Shift+N).
 */
export function K(text: string): string {
  if (MAC) return text;
  return text.replace(/([⌥⇧⌘]{1,3})(?![⇧⌥⌘])([A-Za-z0-9]+|[^\sA-Za-z0-9])/g, (_, mods: string, key: string) => {
    const names = [mods.includes("⌘") && "Ctrl", mods.includes("⌥") && "Alt", mods.includes("⇧") && "Shift"].filter(Boolean);
    return [...names, key === "⏎" ? "Enter" : key].join("+");
  });
}
