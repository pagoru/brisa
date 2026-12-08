/** The screens a preview shows side by side: their sizes, and the scale that fits them all. */

export const PRESETS = {
  fill: { label: "Fill", width: 0, height: 0 },
  se: { label: "iPhone SE 375 × 667", width: 375, height: 667 },
  phone: { label: "iPhone 393 × 852", width: 393, height: 852 },
  android: { label: "Android 412 × 915", width: 412, height: 915 },
  tablet: { label: "iPad 768 × 1024", width: 768, height: 1024 },
  laptop: { label: "Laptop 1280 × 800", width: 1280, height: 800 },
  desktop: { label: "Desktop 1440 × 900", width: 1440, height: 900 },
  full: { label: "Full HD 1920 × 1080", width: 1920, height: 1080 },
};

/** What a page is told to prefer. `system` leaves it what the computer says. */
export type Theme = "system" | "light" | "dark";

/** `width` and `height` are only read for a custom size. No `theme` is `system`. */
export type Screen = {
  id: number;
  size: keyof typeof PRESETS | "custom";
  width?: number;
  height?: number;
  turned?: boolean;
  theme?: Theme;
};

export const MOST = 4;

/** The saved screens. Layouts saved before there were several have one `size` and `turned`. */
export function screensFrom(saved: { screens?: Screen[]; size?: Screen["size"]; turned?: boolean }): Screen[] {
  return saved.screens?.length ? saved.screens : [{ id: 0, size: saved.size ?? "fill", turned: saved.turned }];
}

/** Width and height as shown. Both are 0 for a screen that fills the card. */
export function dimensions(screen: Screen): [number, number] {
  const size = screen.size === "custom"
    ? { width: screen.width ?? 800, height: screen.height ?? 600 }
    : PRESETS[screen.size] ?? PRESETS.fill;
  return screen.turned ? [size.height, size.width] : [size.width, size.height];
}

/** A typed width or height, kept within what a frame can sensibly be. */
export const clampSide = (typed: number) => Math.min(4000, Math.max(100, Math.round(typed) || 100));

/** One more screen, of a kind not shown yet: phone, desktop, then tablet. */
export function addScreen(screens: Screen[]): Screen[] {
  if (screens.length >= MOST) return screens;
  const next = Math.max(...screens.map((s) => s.id)) + 1;
  // A screen that fills the card has no place beside others, so it becomes the desktop one.
  const shown = screens.map((s): Screen => (s.size === "fill" ? { ...s, size: "desktop", turned: false } : s));
  const widths = shown.map((s) => dimensions(s)[0]);
  const size = !widths.some((w) => w < 600)
    ? "phone"
    : !widths.some((w) => w >= 1200) ? "desktop" : "tablet";
  // It takes the theme the others agree on.
  const added: Screen = { id: next, size, ...shared(shown) && { theme: shared(shown) } };
  // At the end: moving the other frames in the page would load them again.
  return [...shown, added];
}

/** The theme all screens have, or nothing when they differ. */
export function shared(screens: Screen[]): Theme | undefined {
  const first = screens[0].theme ?? "system";
  return screens.every((s) => (s.theme ?? "system") === first) ? first : undefined;
}

/** Whether these are one page in light and in dark, side by side. */
export const isThemeSplit = (screens: Screen[]) =>
  screens.length === 2 && screens[0].theme === "light" && screens[1].theme === "dark" &&
  dimensions(screens[0]).join() === dimensions(screens[1]).join();

/** The first screen twice, in light and in dark. Screens that fill the card share it half each. */
export function themeSplit(screens: Screen[]): Screen[] {
  const [first] = screens;
  const next = Math.max(...screens.map((s) => s.id)) + 1;
  // The first keeps its id, so its page is not loaded again.
  return [{ ...first, theme: "light" }, { ...first, id: next, theme: "dark" }];
}

/** A screen changed. Choosing a size for one that fills half the card gives the other the same. */
export function replaceScreen(screens: Screen[], next: Screen): Screen[] {
  return screens.map((s) => {
    if (s.id === next.id) return next;
    return s.size === "fill" && next.size !== "fill" ? { ...next, id: s.id, theme: s.theme } : s;
  });
}

/**
 * One scale for all, so their sizes compare. `used` is what the row takes besides the screens,
 * such as gaps and the controls above each one.
 */
export function fit(sizes: [number, number][], room: { width: number; height: number }, used = { width: 0, height: 0 }) {
  const width = sizes.reduce((sum, [w]) => sum + w, 0);
  const height = Math.max(0, ...sizes.map(([, h]) => h));
  if (!width || !height) return 1;
  return Math.max(0, Math.min(1, (room.width - used.width) / width, (room.height - used.height) / height));
}
