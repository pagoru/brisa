/** What plugins change in the window of Brisa, drawn by its own parts. All of it is nothing while no plugin does. */
import type { IDockviewPanelProps } from "dockview-react";
import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { addIcons } from "../../icons";
import { useProject } from "../../project";
import "./kit.css";
import "./window.css";
import { setSchemes } from "../../schemes/store";
import { onSettings, setting } from "../../settings/store";
import type { Action, PanelProps } from "../api/brisa";
import { Toasts } from "./asking";
import { panelOf } from "./cards";
import { Diff } from "./diffs";
import { matchesGlob } from "./glob";
import { startMarket } from "../market";
import { nameOf, preferInstalled, sourceIn, startPlugins, useItems } from "./host";
import { plugins } from "../list";
import { Draw, Drawn, iconFor } from "./kit";
import { start } from "./menus";
import { frontRoot } from "./projects";
import { badgeOf, cards, changes, fileIcons, headerParts, headers, onRegistry, panels, plain, rails, schemes, slots, styles, themes, titles, useRegistry, type Running } from "./registry";

/** What a panel gets: whether it is in sight, and how wide it is. */
function usePanelProps(card: IDockviewPanelProps): PanelProps {
  const { api, params } = card;
  const [shown, setShown] = useState(api.isVisible);
  const [width, setWidth] = useState(api.width);
  useEffect(() => {
    const events = [api.onDidVisibilityChange((e) => setShown(e.isVisible)), api.onDidDimensionsChange((e) => e.width && setWidth(e.width))];
    return () => events.forEach((it) => it.dispose());
  }, [api]);
  const inner = (params.panel ? params.params : params) as Record<string, unknown> | undefined;
  return useMemo(() => ({ params: inner ?? {}, shown, width, card }), [inner, shown, width, card]);
}

/** The parts that plugins put around a panel, over it and in its place. `Inner` keeps running while they come and go. */
function Changed({ id, inner, props, given }: { id: string; inner: ComponentType<any>; props: PanelProps; given: object }) {
  useRegistry();
  const { root } = useProject();
  const mine = changes.any() ? changes.in(root).filter(({ it }) => it.panel === id) : [];
  const key = mine.filter(({ it }) => it.change.wrap || it.change.replace).map((it) => it.key).join();
  const Shown = useMemo(() => {
    // The dock's own properties are for the panels of Brisa, which a plugin gets as a component without any.
    let now: ComponentType<any> = key ? () => createElement(inner, latest.current) : inner;
    for (const { owner, it } of mine) {
      const { replace, wrap } = it.change;
      if (replace) now = (props) => <Drawn owner={owner}>{createElement(replace, props)}</Drawn>;
      else if (wrap) {
        const before = now, Around = wrap(before);
        now = (props) => <Drawn owner={owner}><Around {...props} /></Drawn>;
      }
    }
    return now;
  }, [key, inner]);
  const latest = useRef(given);
  latest.current = given;
  const parts = (at: "before" | "after") => mine.flatMap(({ owner, it, key }) => {
    const Part = it.change[at];
    return Part ? [<Drawn key={key} owner={owner}><Part {...props} /></Drawn>] : [];
  });
  const [before, after] = [parts("before"), parts("after")];
  return (
    <div className={before.length + after.length ? "panel-changes beside" : "panel-changes"}>
      {before}
      <div className="panel-changed" data-panel={id}><Shown {...(key ? props : given)} /></div>
      {after}
    </div>
  );
}

/** A panel of Brisa, which plugins can change. */
export function changeable<P extends IDockviewPanelProps<any>>(component: string, Inner: ComponentType<P>) {
  const id = panelOf(component);
  const Panel = (given: P) => <Changed id={id} inner={Inner} given={given} props={usePanelProps(given)} />;
  return Object.assign(Panel, { displayName: component });
}

/** In place of a panel of Brisa whose copy does not start, as after an update of Brisa. */
function BadCopy({ component }: { component: string }) {
  const id = sourceIn(plugins.find((it) => it.cards?.includes(component))?.id ?? "") ?? "";
  const copy = useItems().find((it) => it.id === id);
  const wrong = copy?.error ?? copy?.problems[0];
  if (!wrong) return null;
  return (
    <div className="kit-failed">
      <span>Your copy of {nameOf(copy!)} does not start: {wrong}</span>
      <button className="kit-button" onClick={() => void preferInstalled(id, true)}>Use Brisa’s</button>
    </div>
  );
}

/** The card of a panel of Brisa: what its plugin draws, and nothing until it has started. */
export function ownCard(component: string) {
  function Own(given: IDockviewPanelProps<any>) {
    const { root } = useProject();
    // In a zip the project is the zip, which has no plugins of its own.
    const found = useSyncExternalStore(onRegistry, () => {
      const all = cards.all().filter(({ it }) => it.id === component);
      return all.filter(({ owner }) => owner.root === root).at(-1) ?? all.at(-1);
    });
    const Panel = useMemo(() => {
      if (!found) return;
      const { owner, it } = found;
      return (props: PanelProps) => <Drawn owner={owner}><Draw render={it.render} props={props} /></Drawn>;
    }, [found]);
    return Panel ? <Panel params={given.params} shown width={0} card={given} /> : <BadCopy component={component} />;
  }
  return Object.assign(Own, { displayName: component });
}

/** The card of a panel that a plugin adds. */
export function PluginCard(props: IDockviewPanelProps) {
  if (props.params.diff) return <Diff id={props.params.diff} />;
  return <Added {...props} />;
}
function Added(props: IDockviewPanelProps) {
  useRegistry();
  const { root } = useProject();
  const id = String(props.params.panel);
  const given = usePanelProps(props);
  const found = panels.in(root).find(({ it }) => it.id === id);
  const Panel = useMemo(() => {
    if (!found) return;
    const { owner, it } = found;
    return (props: PanelProps) => <Drawn owner={owner}><div className="plugin-panel" data-plugin={owner.id}><Draw render={it.render} props={props} /></div></Drawn>;
  }, [found?.key]);
  const title = found?.it.title;
  useEffect(() => {
    if (title && !props.params.titled && props.api.title !== title && !found?.it.many) props.api.setTitle(title);
  }, [title]);
  if (!Panel) return <div className="center">The plugin of this panel is off</div>;
  return <Changed id={id} inner={Panel} given={given} props={given} />;
}

/** The buttons that plugins add to the tab bar of a panel, and those of a panel of theirs. */
export function PanelActions({ root, component, params }: { root: string; component?: string; params?: Record<string, unknown> }) {
  useRegistry();
  if (!component || !(panels.any() || changes.any())) return null;
  const id = panelOf(component, params);
  const own = component === "plugin" ? panels.in(root).filter(({ it }) => it.id === id).map(({ owner, it }) => ({ owner, actions: it.actions })) : [];
  const added = changes.in(root).filter(({ it }) => it.panel === id).map(({ owner, it }) => ({ owner, actions: it.change.actions }));
  return <>{[...own, ...added].flatMap(({ owner, actions = [] }) => actions.map((it, at) => <ActionButton key={`${owner.id} ${at}`} owner={owner} it={it} />))}</>;
}
const ActionButton = ({ owner, it }: { owner: Running; it: Action }) => (
  <button className={it.on ? "card-action on" : "card-action"} title={it.title} aria-label={it.title} aria-pressed={it.on} onClick={() => start(owner, it.run)}>{iconFor(it.icon, owner)}</button>
);

export function Badge({ root, panel }: { root: string; panel: string }) {
  useRegistry();
  const badge = badgeOf(root, panel);
  if (badge === undefined) return null;
  return <span className={badge === "dot" ? "plugin-badge dot" : "plugin-badge"}>{badge === "dot" ? "" : badge > 99 ? "99+" : badge}</span>;
}
/** The count on the tab of a card. */
export function useTabBadge(root: string, component: string, params?: Record<string, unknown>) {
  useRegistry();
  const badge = badgeOf(root, panelOf(component, params));
  return badge === undefined ? undefined : badge === "dot" ? "•" : badge > 99 ? "99+" : String(badge);
}

/** Whether a plugin draws in one of these places, for those that need room made. */
export function useSlotted(root: string, ...names: string[]) {
  useRegistry();
  return slots.any() && slots.in(root).some(({ it }) => names.includes(it.slot));
}

/** The parts of the title bar that plugins hide. */
export function useHidden(root: string): (part: string) => boolean {
  useRegistry();
  const parts = headerParts.any() ? headerParts.in(root) : [];
  return (part) => parts.some(({ it }) => it[part] === false);
}
/** The title bar and the rail of a plugin, the last one that has any. */
export function useReplaced(root: string, what: "header" | "rail") {
  useRegistry();
  const list = what === "header" ? headers : rails;
  const found = list.any() ? list.in(root).at(-1) : undefined;
  if (!found) return;
  const { owner, it: Part, key } = found;
  return <Drawn key={key} owner={owner} small><Part /></Drawn>;
}
export const titleOf = (root: string) => titles.in(root).at(-1)?.it;

/** What a plugin says once for each project counts once for the window: that of the project in front. */
const ofWindow = <T,>(list: { all: () => { owner: Running; it: T; key: number }[] }) => {
  const all = list.all(), front = frontRoot();
  const roots = new Map<string, string>();
  for (const { owner } of all) if (!roots.has(owner.id) || owner.root === front) roots.set(owner.id, owner.root);
  return all.filter(({ owner }) => roots.get(owner.id) === owner.root);
};

const vars = (colors: Record<string, string> = {}, before = "") => Object.entries(colors).map(([name, value]) => `  --${before}${name}: ${value};`).join("\n");
/** Every theme of a plugin that is on. */
export const pluginThemes = () => ofWindow(themes).map(({ it }) => it).filter((it, at, all) => all.findIndex((other) => other.id === it.id) === at);
const chosenTheme = () => pluginThemes().find((it) => it.id === setting("appearance.pluginTheme"));

function dress() {
  const theme = themes.any() ? chosenTheme() : undefined;
  const text = [
    theme ? `:root[data-theme][data-theme] {\n${vars(theme.colors)}\n${vars(theme.code, "syn-")}\n}` : "",
    ...(styles.any() && !plain() ? ofWindow(styles).map(({ it }) => it) : []),
    ...(changes.any() && !plain() ? ofWindow(changes).flatMap(({ it }) => (it.change.css ? [`[data-panel="${CSS.escape(it.panel)}"] {\n${it.change.css}\n}`] : [])) : []),
  ].filter(Boolean).join("\n");
  const found = document.getElementById("plugin-styles");
  if (text !== (found?.textContent ?? "")) {
    const sheet = found ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "plugin-styles" }));
    sheet.textContent = text;
  }
  const base = theme?.base ?? setting("appearance.theme");
  if (document.documentElement.dataset.theme !== base) document.documentElement.dataset.theme = base;
  setSchemes(Object.fromEntries((schemes.any() ? ofWindow(schemes) : []).map(({ it }) => [it.id, it.scheme])));
  addIcons(fileIcons.any() ? ofWindow(fileIcons).map(({ owner, it }) => ({ fits: (name) => matchesGlob(name, it.pattern), icon: iconFor(it.icon, owner) })) : []);
}

/** Draws nothing: it puts the styles of plugins on the window, and starts them. */
export function PluginLayer() {
  useLayoutEffect(() => {
    const offs = [onRegistry(dress), onSettings(() => queueMicrotask(dress))];
    dress();
    startPlugins().then(startMarket).catch(console.error);
    return () => offs.forEach((off) => off());
  }, []);
  return <Toasts />;
}
