/** What offers a plugin that is off: a line over a file, and the question of a project that names some in its brisa.json. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { readFile } from "../backend";
import { icons } from "../icons";
import { baseName } from "../project";
import { useSettings } from "../settings/store";
import { askedBy, pluginFor, type Asked } from "./asks";
import { itemOf, useItems } from "./host/host";
import { entryOf, failed, install, installFrom, look, useMarket } from "./market";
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
  const [asks, setAsks] = useState<Asked[]>([]);
  useItems();
  useMarket();
  // The first screen comes before.
  const ready = !!values["plugins.chosen"];
  useEffect(() => {
    if (!ready) return;
    let current = true;
    // What is off now: turning one off later is an answer, not a reason to ask.
    readFile(`${root}/brisa.json`).then(async (source) => {
      const all = askedBy(source).filter(({ id }) => !byId(id) || !isOn(id));
      // Others are known once the list is here.
      if (all.some(({ id, address }) => !byId(id) && !itemOf(id) && !address)) await look();
      if (current) setAsks(all);
    }, () => {});
    return () => {
      current = false;
    };
  }, [root, ready]);
  const [done, setDone] = useState(() => (localStorage.getItem(answered(root)) ?? "").split(" "));
  const missing = ({ id, address }: Asked) => (byId(id) ? !pluginOn(id, values) : !itemOf(id) && !!(address || entryOf(id)));
  const off = asks.filter((it) => missing(it) && !done.includes(it.id));
  if (!off.length) return null;
  const close = () => {
    const all = [...new Set([...done, ...asks.map(({ id }) => id)])].filter(Boolean);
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
          off.forEach(({ id }) => byId(id) && turnOn(id));
          // Each of these asks for itself, one after another.
          void (async () => {
            for (const { id, address } of off) if (!byId(id)) await (address ? installFrom(address) : install(id));
          })().catch(failed("Install"));
        }}
      >
        <strong>{baseName(root)} works with {off.length === 1 ? "a plugin that you do not have on" : "plugins that you do not have on"}</strong>
        <span className="hint">Named in its brisa.json. They will be on in all your projects.</span>
        {off.map(({ id, address }) => {
          const it = byId(id), entry = entryOf(id);
          return (
            <div key={id} className="plugin-asked">
              <span className="plugin-offer-icon">{it ? iconOf(it) : icons.puzzle}</span>
              <span><b>{it?.name ?? entry?.manifest.name ?? id}</b><span className="hint">{it?.about ?? address ?? entry?.manifest.about}</span></span>
            </div>
          );
        })}
        <div className="buttons">
          <button type="button" onClick={close}>Not Now</button>
          <button className="primary" autoFocus>Turn On</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
