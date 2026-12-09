/** Primary shortcut modifier: ⌘ on macOS, Ctrl on Linux and Windows. */
export const MAC = navigator.platform.startsWith("Mac") || navigator.userAgent.includes("Mac");

type Mods = { metaKey: boolean; ctrlKey: boolean };
export const isMod = (e: Mods) => (MAC ? e.metaKey : e.ctrlKey);
