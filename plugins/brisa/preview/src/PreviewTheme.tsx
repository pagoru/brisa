import { themeIcons } from "@brisa/parts/icons";
import type { Theme } from "@brisa/parts/preview/screens";

const NAMES: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" };
const THEMES = Object.keys(NAMES) as Theme[];

/** The theme of every screen at once. None is lit when they differ. */
export function ThemeSwitch({ theme, set }: { theme: Theme | undefined; set: (theme: Theme) => void }) {
  return (
    <div className="preview-themes" role="group" aria-label="Page theme">
      {THEMES.map((id) => (
        <button key={id} type="button" title={`${NAMES[id]} theme`} aria-label={`${NAMES[id]} theme`} aria-pressed={id === theme} className={id === theme ? "on" : ""} onClick={() => set(id)}>
          {themeIcons[id]}
        </button>
      ))}
    </div>
  );
}

/** The theme of one screen: each click takes the next. */
export function ThemeButton({ theme, set }: { theme: Theme; set: (theme: Theme) => void }) {
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  const title = `${NAMES[theme]} theme. Click for ${NAMES[next]}`;
  return (
    <button type="button" className="preview-theme" title={title} aria-label={title} onClick={() => set(next)}>
      {themeIcons[theme]}
    </button>
  );
}
