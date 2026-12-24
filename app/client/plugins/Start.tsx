/** The first screen: what to have in Brisa, from a set or one by one. Settings > Plugins > Choose… shows it again. */
import { useEffect, useRef, useState } from "react";
import { logo } from "../icons";
import { railEntries, railId } from "../railEntries";
import { recentPaths } from "../recent";
import { defaults } from "../settings/schema";
import { getSettings, hasSettings, useSettings } from "../settings/store";
import { iconOf } from "./icons";
import { byId, GROUPS, idsOn, picked, plugins, SETS } from "./list";
import { answer, apply, onChoose } from "./store";
import "./start.css";

const lines = (widths: number[], step: number) => widths.map((w, i) => <u key={i} style={{ width: `${w * 9}%`, marginLeft: i % step ? 6 : 0 }} />);

/** A small window with the panels and the rail that a set gives. */
function Picture({ ids }: { ids: string[] }) {
  const rail = ids.includes("rail") ? railEntries.filter((it) => ids.some((id) => byId(id)!.rail === railId(it))) : [];
  return (
    <span className="start-window" aria-hidden>
      <i className="start-files">{lines([7, 5, 8, 6, 4], 3)}</i>
      <span className="start-column wide"><i className="start-code">{lines([5, 8, 6, 9, 4, 7], 4)}</i><i>{lines([4], 1)}</i></span>
      <span className="start-column">
        {ids.includes("preview") && <i className="start-page" />}
        <i>{lines([7, 6, 8], 1)}</i>
        {ids.includes("database") && <i>{lines([8, 8], 1)}</i>}
      </span>
      <span className="start-rail">{rail.map((it) => <span key={railId(it)}>{it.icon}</span>)}</span>
    </span>
  );
}

export function Start() {
  const { values, broken, error } = useSettings();
  const [again, setAgain] = useState(false);
  useEffect(() => onChoose(() => setAgain(true)), []);
  // Without a settings file that can be written, it would come back at each start.
  if (!again && (values["plugins.chosen"] || broken || error)) return null;
  return <Choice again={again} onClose={() => setAgain(false)} />;
}

function Choice({ again, onClose }: { again: boolean; onClose: () => void }) {
  /** Nobody has used Brisa here: the project it was opened with may already be in the history. */
  const [isNew] = useState(() => !again && !hasSettings() && recentPaths().length < 2);
  const [now] = useState(() => idsOn(getSettings().values));
  // Who has Brisa keeps what they have, unless they pick something else.
  const [sets] = useState(() => [
    ...SETS.slice(0, isNew ? 3 : 2).map((it) => ({ ...it, ids: it.ids ?? idsOn(defaults) })),
    ...(isNew ? [] : [{ id: "now", name: "As It Is", about: "All that you have on now. Nothing changes", ids: now }]),
  ]);
  const [set, setSet] = useState(isNew ? "web" : "now");
  const [ids, setIds] = useState(() => sets.find((it) => it.id === set)!.ids);
  const [listed, setListed] = useState(!isNew);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus(), []);

  const start = () => {
    set === "now" ? answer(set) : apply(ids, set);
    onClose();
  };
  return (
    <div
      className="start"
      role="dialog"
      aria-label="What do you want in Brisa?"
      ref={box}
      onKeyDown={(e) => {
        // The keys of the window are not for now.
        e.stopPropagation();
        if (e.key === "Escape" && again) onClose();
      }}
    >
      <div className="start-box">
        <div className="start-title">
          {logo}
          <div>
            <h1>{isNew ? "What do you want in Brisa?" : again ? "Choose what Brisa has" : "What do you want to keep?"}</h1>
            <p>{isNew || again ? "Everything is a plugin. Turn any of them on or off later, in Settings." : "Everything in Brisa is now a plugin. Keep it all, or turn off what you do not use. Settings and data stay."}</p>
          </div>
        </div>
        <div className="start-sets" role="radiogroup" aria-label="Sets">
          {sets.map((it) => (
            <button key={it.id} role="radio" aria-checked={set === it.id} onClick={() => (setSet(it.id), setIds(it.ids))}>
              <Picture ids={it.ids} />
              <b>{it.name}</b>
              <span className="start-about">{it.about}</span>
              <span>{it.ids.length} plugins</span>
            </button>
          ))}
        </div>
        {listed && (
          <div className="start-own">
            {GROUPS.map((group) => (
              <section key={group}>
                <h3>{group}</h3>
                <div>
                  {plugins.filter((it) => it.group === group).sort((a, b) => (group === "Essentials" ? 0 : a.name.localeCompare(b.name))).map((it) => {
                    const on = ids.includes(it.id);
                    return (
                      <button key={it.id} role="checkbox" aria-checked={on} title={it.about} onClick={() => (setSet("own"), setIds(picked(ids, it.id, !on)))}>
                        <span className="start-icon">{iconOf(it)}</span>
                        {it.name}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
        <div className="start-end">
          <button className="start-other" onClick={() => setListed(!listed)}>{listed ? "Hide the List" : "Pick One by One"}</button>
          <span className="fill" />
          <span>{ids.length} plugins</span>
          {again && <button className="start-other" onClick={onClose}>Cancel</button>}
          <button className="primary" onClick={start}>{isNew ? "Start" : again ? "Apply" : "Continue"}</button>
        </div>
      </div>
    </div>
  );
}
