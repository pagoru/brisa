/** Settings > Plugins: everything Brisa has, with a switch for each, and a page about the one that was picked. */
import { useEffect, useState, type ReactNode } from "react";
import { iconOf } from "./icons";
import { setLocal, useSettings } from "../settings/store";
import { byId, GROUPS, pageOn, plugins, pluginOn, switchedOn, usersOf, type Plugin } from "./list";
import { itemOf, nameOf, pluginsFolder, switched, useItems, usersOf as yoursUsing, type Item } from "./host/host";
import { NewPlugin } from "./NewPlugin";
import { chooseAgain, turnOff, turnOn } from "./store";
import { showSettings } from "../project";
import { AboutYours, Yours, yoursMatching } from "./Yours";
import { openPlugins } from "./work";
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
  const [text, setText] = useState("");
  useEffect(() => {
    setAt(id);
    setCreating(id === NEW);
  }, [asked]);
  const mine = words.length ? undefined : itemOf(at ?? "");
  if (mine) return <AboutYours key={mine.id} it={mine} onPick={setAt} />;
  const picked = words.length ? undefined : byId(at ?? "");
  if (picked) return <About it={picked} onPick={setAt} onPage={onPage} />;

  const wanted = [...words, ...text.toLowerCase().split(/\s+/).filter(Boolean)];
  const found = ownMatches(wanted);
  return (
    <div className="plugins-page">
      {!words.length && (
        <div className="plugins-top">
          <input className="plugins-find" type="search" placeholder="Search plugins" aria-label="Search plugins" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
          <button className="action" title="Starts from a set, or pick one by one" onClick={chooseAgain}>Choose…</button>
          <button className="action" title={pluginsFolder()} onClick={() => void openPlugins(undefined, "")}>Open the Plugins Folder</button>
          <button className="action" onClick={() => setCreating(true)}>New Plugin…</button>
        </div>
      )}
      {creating && <NewPlugin onClose={() => setCreating(false)} />}
      {yours.length > 0 && <Yours words={wanted} onPick={setAt} />}
      {GROUPS.map((group) => {
        const list = found.filter((it) => it.group === group);
        // The essentials keep the order of their icons.
        if (group !== "Essentials") list.sort((a, b) => a.name.localeCompare(b.name));
        return list.length > 0 && (
          <section key={group} aria-label={group}>
            <h3>{group}<span>{group === "Essentials" ? "Where Brisa starts. You can turn them off too." : `${list.filter((it) => pluginOn(it.id, values)).length} of ${list.length} on`}</span></h3>
            {list.map((it) => (
              <div key={it.id} className="plugin-row" data-plugin={it.id} onClick={() => setAt(it.id)}>
                <span className="plugin-icon">{iconOf(it)}</span>
                <button className="plugin-name">
                  <b>{it.name}</b>
                  <span>{switchedOn(it, values) && !pluginOn(it.id, values) ? `Waits for ${byId(it.needs!.find((need) => !pluginOn(need, values))!)!.name}` : it.about}</span>
                </button>
                <Switch it={it} />
              </div>
            ))}
          </section>
        );
      })}
      {children}
      {!found.length && !yoursMatching(wanted).length && <div className="none">No plugin matches “{text}”</div>}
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
      <span className="plugin-icon">{iconOf(other)}</span>{other.name}{!pluginOn(other.id, values) && <span>off</span>}
    </button>
  );
  const others = (title: string, list: Plugin[]) => list.length > 0 && <div><h3>{title}</h3><div className="plugin-links">{list.map(link)}</div></div>;
  const { setting } = it;
  return (
    <div className="plugins-page plugin-about">
      <button className="plugins-back" onClick={() => onPick(undefined)}>‹ Plugins</button>
      <header>
        <span className="plugin-big">{iconOf(it)}</span>
        <div className="plugin-title"><b>{it.name}</b><span>Comes with Brisa</span></div>
        {setting && (
          <button className="here" aria-pressed={setting in local} disabled={localBroken} title={setting in local ? "Saved in settings.local.json. Click to follow settings.json again." : "Keep a separate choice on this computer, in settings.local.json"} onClick={() => setLocal(setting, !(setting in local))}>
            {setting in local ? "✓ " : ""}Only this computer
          </button>
        )}
        {on && page && <button className="action" onClick={() => onPage(page)}>Settings</button>}
        <Switch it={it} />
      </header>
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
