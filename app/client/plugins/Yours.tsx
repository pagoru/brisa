/** The plugins that people write and install, in Settings > Plugins: their rows, and a page about each. */
import { useState, type ReactNode } from "react";
import { ask, choose } from "../dialog";
import { forgetKept } from "./host/brisa/own";
import { icons } from "../icons";
import { useProject } from "../project";
import { openOutside } from "../backend";
import { update, useSettings } from "../settings/store";
import type { Setting, State } from "./api/brisa";
import { agree, getItems, hasCopy, isHarmful, itemOf, nameOf, preferInstalled, remove, setOn, startAgain, switched, toAgree, useItems, usersOf, whyNot, type Item } from "./host/host";
import { api as kit, Draw, Drawn, iconFor } from "./host/kit";
import { agreesTo, type Manifest } from "./host/manifest";
import { settingsPages, settingsPanels, useRegistry } from "./host/registry";
import { pluginThemes } from "./host/window";
import { iconOf } from "./icons";
import { agreement, entryOf, failed, install, sure, updateIt, useMarket, type Entry } from "./market";
import { byId } from "./list";
import { isOn, turnOn } from "./store";
import { editPlugin } from "./work";

/** What it may do and change, in words. */
const saysOf = ({ manifest }: { manifest?: Manifest }) => {
  const may = manifest ? agreesTo(manifest) : [];
  const changes = Object.entries(manifest?.changes ?? {}).map(([id, what]) => `${byId(id)?.name ?? id}: ${what}`);
  return { may, changes };
};

/** Turns one on, with what it needs. The first time, and when it asks for more than before, the user agrees first. */
async function start(it: Item) {
  if (toAgree(it)) {
    if (!it.manifest || !(await sure(agreement(it.manifest), `Turn on ${nameOf(it)}?`, "Turn On"))) return;
    agree(it.id);
  } else setOn(it.id, true);
  for (const id of Object.keys(it.manifest?.requires ?? {})) {
    const other = itemOf(id);
    if (byId(id)) isOn(id) || turnOn(id);
    else if (other && whyNot(other)) await start(other);
  }
}

async function stop(it: Item) {
  const users = usersOf(it.id).map(nameOf);
  if (users.length && !(await ask(`${users.join(", ")} ${users.length > 1 ? "need" : "needs"} it, and will be off too.`, { title: `Turn off ${nameOf(it)}?`, okLabel: "Turn Off" }))) return;
  setOn(it.id, false);
}

const Switch = ({ it }: { it: Item }) => (
  <button
    className="switch"
    role="switch"
    aria-label={nameOf(it)}
    aria-checked={switched(it)}
    disabled={!it.manifest || isHarmful(it)}
    onClick={(e) => {
      e.stopPropagation();
      void (switched(it) ? stop(it) : start(it));
    }}
  />
);

// The pictures of a plugin that is not here are not here either.
const pictureOf = (it: { manifest?: Manifest; folder?: string }) => iconFor((!it.folder && /[./]/.test(it.manifest?.icon ?? "") ? undefined : it.manifest?.icon) ?? "star", { folder: it.folder ?? "" } as never);

function Update({ it }: { it: Item }) {
  const { updates, busy } = useMarket();
  if (updates[it.id] === undefined || it.own) return null;
  const title = [updates[it.id] && `Version ${updates[it.id]}`, entryOf(it.id)?.changes].filter(Boolean).join("\n");
  return <button className="action" disabled={busy.has(it.id)} title={title} onClick={(e) => (e.stopPropagation(), void updateIt(it.id).catch(failed(`Update ${nameOf(it)}`)))}>{busy.has(it.id) ? "Updating…" : "Update"}</button>;
}

const Get = ({ it }: { it: Entry }) => {
  const busy = useMarket().busy.has(it.id);
  return <button className="action" disabled={busy} onClick={(e) => (e.stopPropagation(), void install(it.id).catch(failed(`Install ${it.manifest.name}`)))}>{busy ? "Installing…" : "Install"}</button>;
};

/** What there is in the repository and not here. */
export function Browse({ words, onPick, quiet }: { words: string[]; onPick: (id: string) => void; quiet: boolean }) {
  useItems();
  const { entries, looking, error } = useMarket();
  const found = entries.filter((it) => !itemOf(it.id) && words.every((word) => `${it.manifest.name} ${it.id} ${it.manifest.about} ${it.by}`.toLowerCase().includes(word)));
  if (error) return <div className="none">{error}</div>;
  // Those of Brisa above say enough.
  if (!found.length && quiet) return null;
  if (!found.length) return <div className="none">{looking ? "Looking for plugins…" : words.length ? "No plugin matches" : entries.length ? "You have all that there are" : "There are no plugins to install yet"}</div>;
  return (
    <section aria-label="Browse">
      {quiet && <h3>From everyone</h3>}
      {found.map((it) => (
        <div key={it.id} className="plugin-row" data-plugin={it.id} onClick={() => onPick(it.id)}>
          <span className="plugin-icon">{pictureOf(it)}</span>
          <button className="plugin-name"><b>{it.manifest.name}</b><span>{it.manifest.about}</span></button>
          <Get it={it} />
        </div>
      ))}
    </section>
  );
}

/** The page about one that is not installed. */
export function AboutEntry({ it, onPick }: { it: Entry; onPick: (id?: string) => void }) {
  const { may, changes } = saysOf(it);
  const { manifest } = it;
  const source = `https://github.com/pagoru/brisa/tree/master/plugins/${it.id}`;
  return (
    <div className="plugins-page plugin-about">
      <button className="plugins-back" onClick={() => onPick(undefined)}>‹ Browse</button>
      <header>
        <span className="plugin-big">{pictureOf(it)}</span>
        <div className="plugin-title"><b>{manifest.name}</b><span>By {it.by} · {manifest.version}</span></div>
        <button className="action" title={source} onClick={() => void openOutside(source)}>Source</button>
        <Get it={it} />
      </header>
      <p>{manifest.about}</p>
      <div className="plugin-facts">
        <Facts title="May" list={may.length ? may : ["Nothing outside its panels"]} />
        <Facts title="Changes" list={changes} />
        <Facts title="Needs" list={Object.keys(manifest.requires).map((id) => byId(id)?.name ?? entryOf(id)?.manifest.name ?? id)} />
        <Facts title="New in this version" list={it.changes?.split("\n").filter(Boolean) ?? []} />
      </div>
    </div>
  );
}

/** What a row says below the name: what is wrong, or what it is. */
function Line({ it }: { it: Item }) {
  if (it.error || !it.manifest) return <span className="plugin-wrong">{it.error ?? it.problems[0]}</span>;
  const why = switched(it) || isHarmful(it) ? whyNot(it) : undefined;
  return <span>{why ?? it.manifest.about}</span>;
}

const matches = (it: Item, words: string[]) => {
  const text = `${nameOf(it)} ${it.id} ${it.manifest?.about ?? ""} plugins`.toLowerCase();
  return words.every((word) => text.includes(word));
};
/** The copies of the panels of Brisa show in their own rows. */
const others = (it: Item) => !byId(it.id);
export const yoursMatching = (words: string[]) => getItems().filter((it) => others(it) && matches(it, words));

export function Yours({ words, onPick }: { words: string[]; onPick: (id: string) => void }) {
  const found = useItems().filter((it) => others(it) && matches(it, words));
  const section = (title: string, hint: string, list: Item[]) => list.length > 0 && (
    <section aria-label={title}>
      <h3>{title}<span>{hint}</span></h3>
      {list.map((it) => (
        <div key={it.id} className="plugin-row" data-plugin={it.id} onClick={() => onPick(it.id)}>
          <span className="plugin-icon">{pictureOf(it)}</span>
          <button className="plugin-name"><b>{nameOf(it)}</b><Line it={it} /></button>
          <Update it={it} />
          <Switch it={it} />
        </div>
      ))}
    </section>
  );
  return (
    <>
      {section("Yours", "They run from your plugins folder, as you write them", found.filter((it) => it.own))}
      {section("Installed", "Made by others", found.filter((it) => !it.own))}
    </>
  );
}

type Any = { state: State<any>; it: Setting };
/** A setting of a plugin, as its kind is drawn. */
export function OwnSetting({ state, it }: Any) {
  const value = kit.useValue(state);
  const { Field, Select, Switch } = kit;
  const input = (type: string, set: (text: string) => void, more = {}) => <label className="kit-field">{it.label}<input type={type} value={value} onChange={(e) => set(e.target.value)} {...more} /></label>;
  const control = () => {
    if (it.type === "switch") return <Switch label={it.label} on={value} onChange={state.set} />;
    if (it.type === "choice") return <Select label={it.label} value={value} options={it.options} onChange={state.set} />;
    if (it.type === "number") return input("number", (text) => text && state.set(Number(text)), { min: it.min, max: it.max });
    if (it.type === "color") return input("color", state.set);
    if (it.type === "list") return <Field label={it.label} value={value.join("\n")} lines={Math.max(2, value.length + 1)} onChange={(text) => state.set(text.split("\n"))} />;
    return <Field label={it.label} value={value} secret={it.type === "text" && it.secret} onChange={state.set} />;
  };
  return <div className="plugin-setting">{control()}{it.about && <span className="hint">{it.about}</span>}</div>;
}

/** The settings and panels that plugins add to a page. `id` picks those of one plugin. */
export function AddedSettings({ page, id }: { page?: string; id?: string }) {
  useRegistry();
  const { root } = useProject();
  const drawn = settingsPanels.in(root).filter(({ owner, it }) => (id ? owner.id === id && !it.page : !!page && it.page === page));
  const own = id ? settingsPages.in(root).filter(({ owner }) => owner.id === id) : [];
  if (!drawn.length && !own.length) return null;
  return (
    <div className="plugin-settings">
      {own.length > 0 && <h3>Settings</h3>}
      {own.flatMap(({ key, it }) => Object.entries(it.settings).map(([name, setting]) => <OwnSetting key={`${key} ${name}`} it={setting} state={it.states[name]} />))}
      {drawn.map(({ owner, it, key }) => <Drawn key={key} owner={owner}><Draw render={(props: object) => <it.render {...props} />} props={{}} /></Drawn>)}
    </div>
  );
}

const Facts = ({ title, list }: { title: string; list: ReactNode[] }) => list.length > 0 && <div><h3>{title}</h3><ul>{list.map((it, at) => <li key={at}>{it}</li>)}</ul></div>;

/** The page about one. */
export function AboutYours({ it, onPick }: { it: Item; onPick: (id?: string) => void }) {
  useSettings();
  const [busy, setBusy] = useState(false);
  const { may, changes } = saysOf(it);
  const { manifest } = it;
  const why = whyNot(it);
  const link = (id: string) => {
    const other = byId(id), own = itemOf(id);
    if (!other && !own) return <>{id}, which is not here</>;
    return <button className="plugin-link" onClick={() => onPick(id)}><span className="plugin-icon">{other ? iconOf(other) : pictureOf(own!)}</span>{other?.name ?? nameOf(own!)}</button>;
  };
  const doing = (title: string, work: () => Promise<void>) => () => {
    setBusy(true);
    work().catch(failed(title)).finally(() => setBusy(false));
  };
  const away = it.own ? "Remove" : "Uninstall";
  const takeAway = async () => {
    const said = `${it.own ? "Its folder goes to the trash. " : ""}What it kept can stay on this computer, in case it comes back. It asks again for what it may do.`;
    const both = `${away} With Its Data`;
    const answer = await choose(said, { title: `${away} ${nameOf(it)}?` }, ["Cancel", both, away], "Cancel");
    if (answer === "Cancel") return;
    await remove(it.id);
    if (answer === both) await forgetKept(it.id);
    onPick(undefined);
  };
  return (
    <div className="plugins-page plugin-about">
      <button className="plugins-back" onClick={() => onPick(undefined)}>‹ Plugins</button>
      <header>
        <span className="plugin-big">{pictureOf(it)}</span>
        <div className="plugin-title"><b>{nameOf(it)}</b><span>{it.own ? "Yours" : it.from?.address ?? "Installed"}{manifest && ` · ${manifest.version}`}</span></div>
        {it.covers && <button className="action" disabled={busy} title="Your version stays in the plugins folder" onClick={doing("Use the Installed One", () => preferInstalled(it.id, true))}>Use the Installed One</button>}
        <button className="action" disabled={busy} title={it.own ? "Opens its code, with Plugin Tools beside it" : hasCopy(it.id) ? "Goes back to your version, and opens it" : "Opens its code in the plugins folder. It runs from there once you change it"} onClick={doing("Edit", () => editPlugin(it.id))}>Edit</button>
        <Update it={it} />
        <button className="action" disabled={busy} onClick={doing(away, takeAway)}>{away}</button>
        <Switch it={it} />
      </header>
      {(it.error || it.problems.length > 0) && (
        <div className="plugin-failed">
          <span>{[it.error, ...it.problems].filter(Boolean).join("\n")}</span>
          {it.error && <button className="action" onClick={() => startAgain(it.id)}>Start Again</button>}
        </div>
      )}
      {manifest && <p>{manifest.about}</p>}
      {why && (switched(it) || isHarmful(it)) && <p>{why}</p>}
      {manifest && (
        <div className="plugin-facts">
          <Facts title="May" list={may.length ? may : ["Nothing outside its panels"]} />
          <Facts title="Changes" list={changes} />
          <Facts title="Needs" list={Object.keys(manifest.requires).map(link)} />
          <Facts title="Does more with" list={Object.keys(manifest.optional).map(link)} />
          <Facts title="Needed by" list={usersOf(it.id).map(({ id }) => link(id))} />
        </div>
      )}
      <AddedSettings id={it.id} />
      <p className="plugin-folder">{icons.folder} {it.folder}</p>
    </div>
  );
}

/** The themes of plugins, below those of Brisa. */
export function PluginTheme() {
  useRegistry();
  const { values } = useSettings();
  const all = pluginThemes();
  if (!all.length) return null;
  const options = { "": "None", ...Object.fromEntries(all.map(({ id, name }) => [id, name])) };
  const value = values["appearance.pluginTheme"];
  return (
    <div className="plugin-settings">
      <h3>Themes of plugins</h3>
      <kit.Select value={value in options ? value : ""} options={options} onChange={(id) => update("appearance.pluginTheme", id || undefined)} />
    </div>
  );
}
