/** Settings > Right rail: the icons of the rail, each with a switch, in the order they have there. */
import { useState } from "react";
import { icons } from "../icons";
import { K } from "../keys";
import { showSettings } from "../project";
import { railEntries, railId, railNames, type RailEntry } from "../railEntries";
import { hiddenNames, railOrder } from "../railOrder";
import { Control } from "./controls";
import { setShared, useSettings } from "./store";
import { useLayout } from "../_mock/layout";

const WORDS = "right rail icons buttons bar panel show hide";

/** The icons a search names; all of them without one. */
export const railMatches = (words: string[]) =>
  railEntries.filter((it) => words.every((word) => `${WORDS} ${it.label} ${it.about}`.toLowerCase().includes(word)));

export function RailPage({ words }: { words: string[] }) {
  const { values } = useSettings();
  const layout = useLayout();
  const hidden = hiddenNames(values["rail.hidden"]);
  const shown = railOrder(values["rail.order"], railNames).flatMap((name) => railMatches(words).filter((it) => railId(it) === name));
  const [selected, select] = useState("");
  const current = shown.find((it) => railId(it) === selected) ?? shown[0];
  if (!current) return null;

  /** The feature behind the icon is turned off in its own page. */
  const off = (it: RailEntry) => !!it.when && !it.when(values);
  const set = (it: RailEntry, on: boolean) => {
    const next = new Set(hidden);
    if (on) next.delete(railId(it));
    else next.add(railId(it));
    setShared("rail.hidden", railNames.filter((name) => next.has(name)).join(" "));
  };
  const toggle = (it: RailEntry) => (
    <Control
      definition={{ type: "boolean", label: `Show ${it.label}`, default: true, description: "" }}
      value={!off(it) && !hidden.has(railId(it))}
      disabled={off(it)}
      onChange={(on) => set(it, on === true)}
    />
  );
  const turnOn = (it: RailEntry) => (
    <button className="action" onClick={() => showSettings(railId(it) === "ai" ? "ai" : "preview")}>Turn it on</button>
  );
  const count = shown.filter((it) => !off(it) && !hidden.has(railId(it))).length;
  const head = (
    <div className="rail-head">
      <h3>Icons</h3>
      <span>{count} of {shown.length} shown</span>
      <button className="action" disabled={hidden.size === 0} onClick={() => setShared("rail.hidden", "")}>Show all</button>
    </div>
  );

  if (layout === "list") {
    return (
      <>
        {head}
        <div className="group">
          {shown.map((it) => (
            <div key={railId(it)} className="option rail-option">
              <span className="rail-icon">{it.icon}</span>
              <div className="about">
                <div className="title">{it.label}</div>
                <p>{off(it) ? "Turned off in Settings." : it.about}</p>
              </div>
              {it.hint && <kbd>{K(it.hint)}</kbd>}
              {off(it) ? turnOn(it) : toggle(it)}
            </div>
          ))}
        </div>
      </>
    );
  }
  return (
    <>
      {head}
      <div className="languages-page">
        <div className="languages-split">
          <div className="languages-list" aria-label="Icons of the rail">
            {shown.map((it) => (
              <div key={railId(it)} className={`language-item rail-item${it === current ? " on" : ""}${hidden.has(railId(it)) || off(it) ? " away" : ""}`}>
                <button className="pick" aria-pressed={it === current} onClick={() => select(railId(it))}>
                  <span className="rail-icon">{it.icon}</span>
                  <span className="text">
                    <b>{it.label}</b>
                    <span>{off(it) ? "Turned off" : it.about}</span>
                  </span>
                </button>
                {toggle(it)}
              </div>
            ))}
          </div>
          <div className="languages-detail">
            <div className="language-page">
              <div className="language-head">
                <span className="rail-icon">{current.icon}</span>
                <div>
                  <h3>{current.label}</h3>
                  <p>{current.about}.</p>
                </div>
              </div>
              <div className="group">
                <div className="option">
                  <div className="about">
                    <div className="title">Show in the rail</div>
                    <p>{off(current) ? `${current.label} is turned off, so it has no icon.` : "Hidden, it keeps its place for when it is back."}</p>
                  </div>
                  {off(current) ? turnOn(current) : toggle(current)}
                </div>
                {!off(current) && <div className="option">
                  <div className="about">
                    <div className="title">Without the icon</div>
                    <p>{current.hint ? "Opens with its keys, or from Search actions." : "Opens from Search actions."}</p>
                  </div>
                  {current.hint && <kbd>{K(current.hint)}</kbd>}
                </div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
