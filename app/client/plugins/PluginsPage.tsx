/** Settings > Plugins: everything Brisa has, with a switch for each, and a page about the one that was picked. */
import { useEffect, useState, type ReactNode } from "react";
import { kinds } from "../database/kinds";
import { fileIcon, githubMark, icons, viewIcons } from "../icons";
import { railEntries, railId } from "../railEntries";
import { setLocal, useSettings } from "../settings/store";
import { byId, GROUPS, pageOn, plugins, pluginOn, switchedOn, usersOf, type Plugin } from "./list";
import { turnOff, turnOn } from "./store";
import "./plugins.css";

const WORDS = "plugins turn on off panels extensions";

const icon: Record<string, ReactNode> = {
  git: icons.branch,
  rail: icons.panelRight,
  appearance: viewIcons.palette,
  keymap: icons.keyboard,
  storage: viewIcons.server,
  views: icons.panelLeft,
  search: icons.search,
  background: icons.inbox,
  discord: icons.chat,
  packages: icons.shared,
  markdown: fileIcon("a.md"),
  archives: fileIcon("a.zip"),
  workflows: icons.run,
  typescript: fileIcon("a.ts"),
  "css-classes": fileIcon("a.css"),
  prettier: icons.list,
  github: githubMark,
  sync: icons.reload,
  rust: fileIcon("a.rs"),
  php: fileIcon("a.php"),
  lua: fileIcon("a.lua"),
};
const iconOf = (it: Plugin) =>
  icon[it.id] ?? railEntries.find((entry) => railId(entry) === it.rail)?.icon ?? kinds.find((kind) => kind.enabled === it.setting)?.icon;

/** The plugins that a search names; all of them without one. */
export const pluginMatches = (words: string[]) =>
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

type Props = {
  words: string[];
  /** When Settings was last asked for: a new one starts at the list. */
  asked: number;
  onPage: (page: string) => void;
};

export function PluginsPage({ words, asked, onPage }: Props) {
  const { values } = useSettings();
  const [at, setAt] = useState<string>();
  const [text, setText] = useState("");
  useEffect(() => setAt(undefined), [asked]);
  const picked = words.length ? undefined : byId(at ?? "");
  if (picked) return <About it={picked} onPick={setAt} onPage={onPage} />;

  const found = pluginMatches([...words, ...text.toLowerCase().split(/\s+/).filter(Boolean)]);
  return (
    <div className="plugins-page">
      {!words.length && (
        <input className="plugins-find" type="search" placeholder="Search plugins" aria-label="Search plugins" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
      )}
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
      {!found.length && <div className="none">No plugin matches “{text}”</div>}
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
      </div>
    </div>
  );
}
