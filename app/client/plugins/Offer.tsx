/** What offers a plugin that is off: a line over a file, and the question of a project that names some in its brisa.json. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { readFile } from "../backend";
import { icons } from "../icons";
import { baseName } from "../project";
import { useSettings } from "../settings/store";
import { asksOf, pluginFor } from "./asks";
import { iconOf } from "./icons";
import { byId, pluginOn } from "./list";
import { isOn, noOffer, offered, turnOn } from "./store";

/** The plugin to offer over a file, if any. */
export function useOffer(path: string) {
  const { values } = useSettings();
  const [, again] = useState(0);
  const found = values["plugins.offers"] && values["plugins.chosen"] ? pluginFor(path) : undefined;
  if (!found || pluginOn(found.id, values) || !offered(found.id)) return undefined;
  const it = byId(found.id)!;
  return (
    <div className="plugin-offer" role="note">
      <span className="plugin-offer-icon">{iconOf(it)}</span>
      <span className="plugin-offer-text"><b>{it.name}</b> {found.does}.</span>
      <button className="link" onClick={() => turnOn(it.id)}>Turn On</button>
      <button title="Do not offer it again" aria-label="Do not offer it again" onClick={() => (noOffer(it.id), again((n) => n + 1))}>{icons.close}</button>
    </div>
  );
}

const answered = (root: string) => `brisa.pluginAsks:${root}`;

/** Asks once whether to turn on the plugins that a project works with. Asks again when it names others. */
export function ProjectAsks({ root }: { root: string }) {
  const { values } = useSettings();
  const [asks, setAsks] = useState<string[]>([]);
  // The first screen comes before.
  const ready = !!values["plugins.chosen"];
  useEffect(() => {
    if (!ready) return;
    let current = true;
    // What is off now: turning one off later is an answer, not a reason to ask.
    readFile(`${root}/brisa.json`).then((source) => current && setAsks(asksOf(source).filter((id) => !isOn(id))), () => {});
    return () => {
      current = false;
    };
  }, [root, ready]);
  const [done, setDone] = useState(() => (localStorage.getItem(answered(root)) ?? "").split(" "));
  const off = asks.filter((id) => !pluginOn(id, values) && !done.includes(id));
  if (!off.length) return null;
  const close = () => {
    const all = [...new Set([...done, ...asks])].filter(Boolean);
    localStorage.setItem(answered(root), all.join(" "));
    setDone(all);
  };
  return createPortal(
    <div className="scrim">
      <form
        className="dialog plugin-asks"
        role="dialog"
        aria-label="Plugins of this project"
        onKeyDown={(e) => e.key === "Escape" && close()}
        onSubmit={(e) => {
          e.preventDefault();
          close();
          off.forEach(turnOn);
        }}
      >
        <strong>{baseName(root)} works with {off.length === 1 ? "a plugin that is" : "plugins that are"} off</strong>
        <span className="hint">Named in its brisa.json. On is for all your projects.</span>
        {off.map((id) => byId(id)!).map((it) => (
          <div key={it.id} className="plugin-asked">
            <span className="plugin-offer-icon">{iconOf(it)}</span>
            <span><b>{it.name}</b><span className="hint">{it.about}</span></span>
          </div>
        ))}
        <div className="buttons">
          <button type="button" onClick={close}>Not Now</button>
          <button className="primary" autoFocus>Turn On</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
