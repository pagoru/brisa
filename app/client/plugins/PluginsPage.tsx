/** Settings > Plugins: everything Brisa has, with a switch for each, and a page about the one that was picked. */
import { useEffect, useState, type ReactNode } from "react";
import { iconOf } from "./icons";
import { setLocal, useSettings } from "../settings/store";
import { byId, GROUPS, pageOn, plugins, pluginOn, removedFrom, switchedOn, usersOf, type Plugin } from "./list";
import { hasCopy, itemOf, nameOf, pluginsFolder, preferInstalled, sourceIn, startAgain, switched, useItems, usersOf as yoursUsing, type Item } from "./host/host";
import { NewPlugin } from "./NewPlugin";
import { chooseAgain, turnOff, turnOn, uninstall } from "./store";
import { showSettings } from "../project";
import { entryOf, failed, installFrom, look, updateIt, useMarket } from "./market";
import { AboutEntry, AboutYours, Browse, Yours, yoursMatching } from "./Yours";
import { tidyFolder } from "./folder";
import { editPlugin, openPlugins } from "./work";
import "./plugins.css";
import "./tools.css";

const WORDS = "plugins turn on off panels extensions";

/** The plugins that a search names; all of them without one. */
export const pluginMatches = (words: string[]) => [...yoursMatching(words), ...ownMatches(words)];
const ownMatches = (words: string[]) =>
  plugins.filter((it) => {
    const text = `${WORDS} ${it.name} ${it.group} ${it.about} ${it.adds.join(" ")}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

function Switch({ it }: { it: Plugin }) {
  const { values, project, broken, localBroken, local } = useSettings();
  const on = pluginOn(it.id, values);
  const key = it.setting ?? "plugins.off";
  const fixed = key in project;
  return (
    <button
      className="switch"
      role="switch"
      aria-label={it.name}
      aria-checked={on}
      title={fixed ? "Set by this project’s brisa.json" : undefined}
      disabled={fixed || (key in local ? localBroken : broken)}
      onClick={(e) => {
        e.stopPropagation();
        on ? void turnOff(it.id) : turnOn(it.id);
      }}
    />
  );
}

const Install = ({ it }: { it: Plugin }) => (
  <button className="action" title="Its code comes with Brisa, so nothing is downloaded" onClick={(e) => (e.stopPropagation(), turnOn(it.id))}>Install</button>
);
const Uninstall = ({ it }: { it: Plugin }) => {
  const { project } = useSettings();
  const fixed = (it.setting ?? "plugins.off") in project;
  return <button className="action" disabled={fixed} title={fixed ? "Set by this project’s brisa.json" : "Browse has it if you want it back"} onClick={() => void uninstall(it.id).then((gone) => (gone ? tidyFolder() : undefined)).catch(failed("Uninstall"))}>Uninstall</button>;
};

function Row({ it, onPick }: { it: Plugin; onPick: (id: string) => void }) {
  const { values } = useSettings();
  const waits = switchedOn(it, values) && !pluginOn(it.id, values);
  return (
    <div className="plugin-row" data-plugin={it.id} onClick={() => onPick(it.id)}>
      <span className="plugin-icon">{iconOf(it)}</span>
      <button className="plugin-name">
        <b>{it.name}</b>
        <span>{waits ? `Waits for ${byId(it.needs!.find((need) => !pluginOn(need, values))!)!.name}` : it.about}</span>
      </button>
      {removedFrom(it, values) ? <Install it={it} /> : <Switch it={it} />}
    </div>
  );
}

async function updateAll(ids: string[]) {
  for (const id of ids) await updateIt(id).catch(failed(`Update ${nameOf(itemOf(id)!)}`));
}

/** No id of a plugin: it asks for a new one. */
const NEW = "+";
export const newPlugin = () => showSettings(`plugin:${NEW}`);

type Props = {
  words: string[];
  /** When Settings was last asked for: a new one starts at the list. */
  asked: number;
  /** The plugin to show at first. */
  id?: string;
  onPage: (page: string) => void;
  /** The settings of the page, below the list. */
  children?: ReactNode;
};

export function PluginsPage({ words, asked, id, onPage, children }: Props) {
  const { values } = useSettings();
  const yours = useItems();
  const [creating, setCreating] = useState(id === NEW);
  const [at, setAt] = useState(id);
  const [browsing, setBrowsing] = useState(false);
  /** Of a Git repository, while one is typed. */
  const [address, setAddress] = useState<string>();
  const { updates, looking } = useMarket();
  const [text, setText] = useState("");
  useEffect(() => {
    setAt(id);
    setCreating(id === NEW);
  }, [asked]);
  const mine = words.length || byId(at ?? "") ? undefined : itemOf(at ?? "");
  if (mine) return <AboutYours key={mine.id} it={mine} onPick={setAt} />;
  const entry = words.length || !browsing ? undefined : entryOf(at ?? "");
  if (entry) return <AboutEntry it={entry} onPick={setAt} />;
  const picked = words.length ? undefined : byId(at ?? "");
  if (picked) return <About it={picked} onPick={setAt} onPage={onPage} />;

  const wanted = [...words, ...text.toLowerCase().split(/\s+/).filter(Boolean)];
  const matching = ownMatches(wanted);
  // A search in all of Settings finds those that are not installed too.
  const found = words.length ? matching : matching.filter((it) => !removedFrom(it, values));
  const removed = matching.filter((it) => removedFrom(it, values)).sort((a, b) => a.name.localeCompare(b.name));
  const waiting = Object.keys(updates);
  const add = async () => {
    const id = await installFrom(address!.trim());
    if (id) setAddress(undefined), setBrowsing(false), setAt(id);
  };
  return (
    <div className="plugins-page">
      {!words.length && (
        <div className="plugins-top">
          <div className="kit-segmented" role="radiogroup" aria-label="Which plugins">
            <button role="radio" aria-checked={!browsing} onClick={() => setBrowsing(false)}>Installed</button>
            <button role="radio" aria-checked={browsing} onClick={() => (setBrowsing(true), void look())}>Browse</button>
          </div>
          <input className="plugins-find" type="search" placeholder="Search plugins" aria-label="Search plugins" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
          {browsing ? (
            <>
              <button className="action" title="A Git repository with one plugin" aria-pressed={address !== undefined} onClick={() => setAddress(address === undefined ? "" : undefined)}>From Address…</button>
              <button className="action" disabled={looking} onClick={() => void look(true)}>Look Again</button>
            </>
          ) : (
            <>
          {waiting.length > 1 && <button className="action" onClick={() => void updateAll(waiting)}>Update All</button>}
          <button className="action" title="Starts from a set, or pick one by one" onClick={chooseAgain}>Choose…</button>
          <button className="action" title={pluginsFolder()} onClick={() => void openPlugins(undefined, "")}>Open the Plugins Folder</button>
          <button className="action" onClick={() => setCreating(true)}>New Plugin…</button>
            </>
          )}
        </div>
      )}
      {browsing && !words.length && address !== undefined && (
        <form className="plugins-address" onSubmit={(e) => (e.preventDefault(), void add().catch(failed("Add a Plugin")))}>
          <input autoFocus aria-label="Address of a Git repository" placeholder="https://github.com/someone/plugin" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} />
          <button className="action" disabled={!address.trim()}>Add</button>
        </form>
      )}
      {creating && <NewPlugin onClose={() => setCreating(false)} />}
      {browsing && !words.length ? <>
        {removed.length > 0 && (
          <section aria-label="From Brisa">
            <h3>From Brisa<span>You uninstalled them. They come back at once, without a download.</span></h3>
            {removed.map((it) => <Row key={it.id} it={it} onPick={setAt} />)}
          </section>
        )}
        <Browse words={wanted} onPick={setAt} quiet={removed.length > 0} />
      </> : <>
      {yours.length > 0 && <Yours words={wanted} onPick={setAt} />}
      {GROUPS.map((group) => {
        const list = found.filter((it) => it.group === group);
        // The essentials keep the order of their icons.
        if (group !== "Essentials") list.sort((a, b) => a.name.localeCompare(b.name));
        return list.length > 0 && (
          <section key={group} aria-label={group}>
            <h3>{group}<span>{group === "Essentials" ? "Where Brisa starts. You can turn them off too." : `${list.filter((it) => pluginOn(it.id, values)).length} of ${list.length} on`}</span></h3>
            {list.map((it) => <Row key={it.id} it={it} onPick={setAt} />)}
          </section>
        );
      })}
      {children}
      {!found.length && !yoursMatching(wanted).length && <div className="none">{text ? `No plugin matches “${text}”` : "Nothing is installed. Browse has all there is."}</div>}
      </>}
    </div>
  );
}

function About({ it, onPick, onPage }: { it: Plugin; onPick: (id?: string) => void; onPage: (page: string) => void }) {
  const { values, local, localBroken } = useSettings();
  const on = pluginOn(it.id, values);
  const users = usersOf(it.id, values);
  const page = it.pages?.find((id) => pageOn(id, values));
  const parts = plugins.filter((other) => other.needs?.includes(it.id) && ["Databases", "Files", "Languages"].includes(other.group));
  const link = (other: Plugin) => (
    <button key={other.id} className="plugin-link" onClick={() => onPick(other.id)}>
      <span className="plugin-icon">{iconOf(other)}</span>{other.name}{!pluginOn(other.id, values) && <span>{removedFrom(other, values) ? "not installed" : "off"}</span>}
    </button>
  );
  const others = (title: string, list: Plugin[]) => list.length > 0 && <div><h3>{title}</h3><div className="plugin-links">{list.map(link)}</div></div>;
  const { setting } = it;
  return (
    <div className="plugins-page plugin-about">
      <button className="plugins-back" onClick={() => onPick(undefined)}>‹ Plugins</button>
      <header>
        <span className="plugin-big">{iconOf(it)}</span>
        <div className="plugin-title"><b>{it.name}</b><span>{removedFrom(it, values) ? "From Brisa, not installed" : "From Brisa"}</span></div>
        {setting && (
          <button className="here" aria-pressed={setting in local} disabled={localBroken} title={setting in local ? "Saved in settings.local.json. Click to follow settings.json again." : "Keep a separate choice on this computer, in settings.local.json"} onClick={() => setLocal(setting, !(setting in local))}>
            {setting in local ? "✓ " : ""}Only this computer
          </button>
        )}
        {on && page && <button className="action" onClick={() => onPage(page)}>Settings</button>}
        {removedFrom(it, values) ? <Install it={it} /> : (
          <>
            <EditOfficial key={it.id} id={it.id} />
            <Uninstall it={it} />
            <Switch it={it} />
          </>
        )}
      </header>
      <CopyState id={it.id} />
      <p>{it.about}.</p>
      <div className="plugin-facts">
        {it.adds.length > 0 && <div><h3>Adds</h3><ul>{it.adds.map((text) => <li key={text}>{text}</li>)}</ul></div>}
        {others("Needs", (it.needs ?? []).map((id) => byId(id)!))}
        {others("Parts for it", parts)}
        {others("Needed by", users.filter((other) => !parts.includes(other)))}
        <ChangedBy id={it.id} onPick={onPick} />
      </div>
    </div>
  );
}

const copyOf = (id: string) => {
  const from = sourceIn(id);
  return from ? itemOf(from) : undefined;
};
/** Its code, for those that have a panel. */
function EditOfficial({ id }: { id: string }) {
  useItems();
  const [busy, setBusy] = useState(false);
  const from = sourceIn(id);
  if (!from) return null;
  const copy = copyOf(id), name = byId(from)!.name;
  const doing = (title: string, work: () => Promise<void>) => () => {
    setBusy(true);
    work().catch(failed(title)).finally(() => setBusy(false));
  };
  const what = from === id ? "its code" : `the code of ${name}, which it is part of,`;
  return (
    <>
      {copy && <button className="action" disabled={busy} title="Your version stays in the plugins folder" onClick={doing("Use Brisa’s", () => preferInstalled(from, true))}>Use Brisa’s</button>}
      <button className="action" disabled={busy} title={hasCopy(from) && !copy ? "Goes back to your version, and opens it" : `Opens ${what} in the plugins folder. It runs from there once you change it`} onClick={doing("Edit", () => editPlugin(id))}>Edit</button>
    </>
  );
}
/** Whether it runs from a copy, and what is wrong with that. */
function CopyState({ id }: { id: string }) {
  useItems();
  const copy = copyOf(id);
  if (!copy) return null;
  const wrong = copy.error ?? copy.problems[0];
  if (wrong) return <div className="plugin-failed"><span>{wrong}</span><button className="action" onClick={() => startAgain(copy.id)}>Start Again</button></div>;
  return <p className="hint">You changed it, so it runs from the plugins folder. Updates of Brisa do not change it.</p>;
}

/** The plugins of others that change or need this one, and are on. */
function ChangedBy({ id, onPick }: { id: string; onPick: (id: string) => void }) {
  const all = useItems();
  const changers = all.filter((it) => switched(it) && it.manifest?.changes[id]);
  const users = yoursUsing(id);
  if (!changers.length && !users.length) return null;
  const link = (it: Item) => <button className="plugin-link" onClick={() => onPick(it.id)}>{nameOf(it)}</button>;
  return (
    <>
      {changers.length > 0 && <div><h3>Changed by</h3><ul>{changers.map((it) => <li key={it.id}>{link(it)} {it.manifest!.changes[id]}</li>)}</ul></div>}
      {users.length > 0 && <div><h3>Also needed by</h3><div className="plugin-links">{users.map((it) => <span key={it.id}>{link(it)}</span>)}</div></div>}
    </>
  );
}
