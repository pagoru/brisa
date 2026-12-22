/** Settings > Project: the open project's own background colors, kept in the user's settings.json by folder name. */
import { ownColors, projectTones } from "../glow";
import { icons } from "../icons";
import { hexOf, MOST, toneOf } from "../projectColors";
import { useSync } from "../sync/store";
import { layerOf, setProjectColors, useSettings } from "./store";

const KEY = "appearance.projectColors";

export function ProjectColors({ name }: { name: string }) {
  const state = useSettings();
  const sync = useSync();
  const { values } = state;
  const own = ownColors(name, values);
  // Until the first change, the colors that its name gives it.
  const colors = own ?? projectTones(name, values).map(hexOf);
  const local = layerOf(KEY) === "local";
  const byProject = KEY in state.project;
  const disabled = byProject || (local ? state.localBroken : state.broken);
  /** A neighbor of the last color, to start from. */
  const another = () => {
    const last = toneOf(colors.at(-1)!);
    return hexOf({ ...last, hue: (last.hue + 40) % 360 });
  };
  const save = (next: string[]) => setProjectColors(name, next);

  return (
    <>
      <h3>Background</h3>
      <div className="group">
        <div className={`option${own ? " modified" : ""}`}>
          <div className="about">
            <div className="title">
              Colors
              {own && (
                <button className="reset" title="Back to the colors that the project's name gives it" disabled={disabled} onClick={() => setProjectColors(name, undefined)}>
                  ↺ Reset
                </button>
              )}
            </div>
            <p>
              The glow behind the window, the project's badge and its card in the project menu. Up to {MOST} colors.
              {!own && " These come from the project's name; click one to change it."}
            </p>
            <code>{KEY}</code>
            {!values["appearance.projectGlow"] && <p>The glow is off in Appearance, so only the badge and the card show them.</p>}
            {byProject && <p className="override">Set by this project’s brisa.json, which wins here.</p>}
          </div>
          <div className="project-colors">
            {colors.map((color, i) => (
              <span key={i}>
                <input
                  type="color"
                  aria-label={`Color ${i + 1}`}
                  title={color}
                  disabled={disabled}
                  value={color}
                  onChange={(e) => save(colors.map((it, at) => (at === i ? e.target.value : it)))}
                />
                {colors.length > 1 && (
                  <button title="Remove this color" aria-label={`Remove color ${i + 1}`} disabled={disabled} onClick={() => save(colors.filter((_, at) => at !== i))}>
                    {icons.close}
                  </button>
                )}
              </span>
            ))}
            {colors.length < MOST && (
              <button className="add" title="Add a color" aria-label="Add a color" disabled={disabled} onClick={() => save([...colors, another()])}>
                +
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="note">
        Kept in your own settings for every project folder called <code>{name}</code>, not in the project.{" "}
        {local
          ? "This computer has its own project colors, so they are not synced."
          : sync.enabled
          ? "Sync brings them to your other computers."
          : "Turn on Settings > Sync to have them on your other computers."}
      </p>
    </>
  );
}
