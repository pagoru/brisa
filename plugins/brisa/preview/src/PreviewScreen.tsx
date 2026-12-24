import { useState } from "react";
import { clampSide, dimensions, PRESETS, type Screen } from "@brisa/parts/preview/screens";
import { ThemeButton } from "./PreviewTheme";

/** One side of a custom size. It applies on Enter or on leaving the field. */
function Side({ label, value, set }: { label: string; value: number; set: (value: number) => void }) {
  const [typed, setTyped] = useState<string>();
  const apply = () => {
    if (typed !== undefined) set(clampSide(Number(typed)));
    setTyped(undefined);
  };
  return (
    <input
      className="preview-side"
      inputMode="numeric"
      title={label}
      aria-label={label}
      value={typed ?? value}
      onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))}
      onFocus={(e) => e.target.select()}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        apply();
      }}
    />
  );
}

/** Size, rotation and theme of one screen. `many` when it sits beside others, where none can fill the card. */
export function ScreenControls(
  { screen, many, change, remove }: { screen: Screen; many: boolean; change: (next: Screen) => void; remove?: () => void },
) {
  const [width, height] = dimensions(screen);
  const choose = (size: Screen["size"]) => {
    // A custom size starts from the one shown.
    if (size === "custom") change({ id: screen.id, theme: screen.theme, size, width: width || 800, height: height || 600 });
    else change({ id: screen.id, theme: screen.theme, size, turned: screen.turned });
  };
  // The fields show what is on screen; saved sides are as before rotating.
  const resize = (w: number, h: number) =>
    change({ ...screen, width: screen.turned ? h : w, height: screen.turned ? w : h });

  return (
    <>
      <select value={screen.size} aria-label="Screen size" onChange={(e) => choose(e.target.value as Screen["size"])}>
        {Object.entries(PRESETS).filter(([id]) => !many || id !== "fill" || screen.size === "fill").map(([id, { label }]) => (
          <option key={id} value={id}>{label}</option>
        ))}
        <option value="custom">Custom</option>
      </select>
      {screen.size === "custom" && (
        <>
          <Side label="Width" value={width} set={(w) => resize(w, height)} />
          ×
          <Side label="Height" value={height} set={(h) => resize(width, h)} />
        </>
      )}
      <button type="button" title="Swap width and height" disabled={!width} onClick={() => change({ ...screen, turned: !screen.turned })}>Rotate</button>
      {many && <ThemeButton theme={screen.theme ?? "system"} set={(theme) => change({ ...screen, theme })} />}
      {remove && <button type="button" title="Remove this screen" onClick={remove}>✕</button>}
    </>
  );
}
