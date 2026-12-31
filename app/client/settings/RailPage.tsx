/** Settings > Rail: what the rail holds, in its order. Each icon has a switch; rows are dragged, or moved with the arrow keys. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { icons } from "../icons";
import { K } from "../keys";
import { showSettings } from "../project";
import { pluginOn } from "../plugins/list";
import { turnOn } from "../plugins/store";
import { inRail, railEntries, railId, railNames, railPlugin, railReady, setInRail, tasksEntry } from "../railEntries";
import { addEntry, DIVIDER, FILL, isSeparator, moveEntry, railOrder, railText, removeEntry, SPACE, TASKS } from "../railOrder";
import { pluginEntries, usePluginEntries } from "../plugins/host/rail";
import { Control } from "./controls";
import { update, useSettings } from "./store";

const WORDS = "rail icons buttons bar panel show hide order right left bottom side size";

const glyph = (children: ReactNode) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
const grip = (
  <svg viewBox="0 0 12 16" fill="currentColor" aria-hidden>
    {[4, 8, 12].map((y) => [4, 8].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" />))}
  </svg>
);

const separators = [
  { name: SPACE, label: "Space", about: "A small gap", icon: glyph(<path d="M3 4.5h10M3 11.5h10" strokeDasharray="1 2.5" />) },
  { name: DIVIDER, label: "Line", about: "A thin line across the rail", icon: glyph(<path d="M2.5 8h11" />) },
  { name: FILL, label: "Flexible space", about: "Takes the room that is left: what follows goes to the bottom", icon: glyph(<path d="M8 2.5v11M5.5 5L8 2.5 10.5 5M5.5 11L8 13.5 10.5 11" />) },
];

type Item = { label: string; about: string; icon: ReactNode; hint?: string };
const itemOf = (name: string): Item =>
  name === TASKS ? tasksEntry : separators.find((it) => it.name === name) ?? [...railEntries, ...pluginEntries()].find((it) => railId(it) === name) ?? { label: name.replace(/^plugin:/, ""), about: "Its plugin is off", icon: icons.star };

/** The buttons a search names; all of them without one. */
export const railMatches = (words: string[]) =>
  [...railNames, ...pluginEntries().map(railId), TASKS].filter((name) => {
    const { label, about } = itemOf(name);
    const text = `${WORDS} ${label} ${about}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

/** A row on the move, by its place, or a new separator by its name. */
type Dragged = number | string;

export function RailPage({ words }: { words: string[] }) {
  const { values } = useSettings();
  const list = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<Dragged>();
  const [over, setOver] = useState<number>();
  const [added, setAdded] = useState<number>();
  /** The row whose handle gets the focus after a move with the keys. */
  const focus = useRef<number>(undefined);
  const stop = useRef<() => void>(undefined);
  /** A drag that ends on its own button is no click on it. */
  const moved = useRef(false);

  const order = railOrder(values["rail.order"], [...railNames, ...usePluginEntries().map(railId)]);
  const searching = words.length > 0;
  const found = railMatches(words);
  const buttons = order.filter((name) => found.includes(name));
  const shown = buttons.filter((name) => inRail(name, values)).length;
  const save = (next: string[]) => update("rail.order", railText(next));

  useEffect(() => {
    if (focus.current === undefined) return;
    list.current?.querySelector<HTMLElement>(`[data-at="${focus.current}"] .rail-grip`)?.focus();
    focus.current = undefined;
  });
  useEffect(() => () => stop.current?.(), []);

  const add = (at: number, name: string) => {
    save(addEntry(order, at, name));
    setAdded(at);
  };

  /** Pointer events instead of HTML5 drag and drop, which the webviews handle poorly. */
  const press = (e: ReactPointerEvent, what: Dragged) => {
    if (e.button !== 0) return;
    const startY = e.clientY;
    const startX = e.clientX;
    const page = list.current?.closest<HTMLElement>(".page");
    let started = false;
    let slot: number | undefined;
    let x = startX;
    let y = startY;
    let frame = 0;
    moved.current = false;

    const place = () => {
      const box = list.current?.getBoundingClientRect();
      if (!box) return;
      const rows = [...list.current!.querySelectorAll<HTMLElement>("[data-at]")];
      const next = rows.findIndex((row) => {
        const { top, height } = row.getBoundingClientRect();
        return y < top + height / 2;
      });
      // A new separator let go outside the list is not added.
      const outside = typeof what === "string" && (x < box.left || x > box.right || y < box.top - 8 || y > box.bottom + 8);
      slot = outside ? undefined : next < 0 ? rows.length : next;
      setOver(slot);
    };
    /** Near the top or bottom of the page, it scrolls. */
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      if (!page) return;
      const { top, bottom } = page.getBoundingClientRect();
      const speed = y < top + 40 ? y - top - 40 : y > bottom - 40 ? y - bottom + 40 : 0;
      if (!speed) return;
      const before = page.scrollTop;
      page.scrollTop += Math.max(-14, Math.min(14, speed / 3));
      if (page.scrollTop !== before) place();
    };
    const move = (m: PointerEvent) => {
      if (!started && Math.hypot(m.clientX - startX, m.clientY - startY) < 4) return;
      if (!started) {
        started = moved.current = true;
        setDragged(what);
        frame = requestAnimationFrame(scroll);
      }
      ({ clientX: x, clientY: y } = m);
      place();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      stop.current = undefined;
      setDragged(undefined);
      setOver(undefined);
    };
    const drop = () => {
      end();
      if (!started || slot === undefined) return;
      if (typeof what === "string") add(slot, what);
      else if (slot !== what && slot !== what + 1) save(moveEntry(order, what, slot));
    };
    // Escape drops the drag, not the dialog.
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== "Escape" || !started) return;
      k.preventDefault();
      k.stopImmediatePropagation();
      end();
    };
    stop.current?.();
    stop.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
  };

  const keys = (e: KeyboardEvent, at: number) => {
    const to = e.key === "ArrowUp" ? at - 1 : e.key === "ArrowDown" ? at + 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    if (to < 0 || to >= order.length) return;
    focus.current = to;
    save(moveEntry(order, at, to > at ? to + 1 : to));
  };

  const row = (name: string, at: number) => {
    const { label, about, icon, hint } = itemOf(name);
    const separator = isSeparator(name);
    const ready = separator || railReady(name, values);
    const on = separator || inRail(name, values);
    const moving = dragged !== undefined;
    const className = [
      "option rail-option",
      separator && "separator",
      !searching && "movable",
      !on && "away",
      dragged === at && "dragged",
      added === at && "added",
      moving && over === at && "before",
      moving && over === order.length && at === order.length - 1 && "after",
    ].filter(Boolean).join(" ");
    return (
      <div
        key={separator ? `${name}${at}` : name}
        className={className}
        data-at={searching ? undefined : at}
        onAnimationEnd={() => setAdded(undefined)}
        onPointerDown={(e) => {
          if (searching || (e.target as HTMLElement).closest("button:not(.rail-grip)")) return;
          press(e, at);
        }}
      >
        {!searching && (
          <button className="rail-grip" title="Drag to move, or use the up and down keys" aria-label={`Move ${label}`} onKeyDown={(e) => keys(e, at)}>
            {grip}
          </button>
        )}
        <span className="rail-icon">{icon}</span>
        <div className="about">
          {separator ? <span title={about}>{label}</span> : (
            <>
              <div className="title">{label}</div>
              <p>{ready ? about : "Turned off, so it has no icon"}</p>
            </>
          )}
        </div>
        {hint && <kbd>{K(hint)}</kbd>}
        {separator && (
          <button title={`Remove ${label}`} aria-label={`Remove ${label}`} onClick={() => save(removeEntry(order, at))}>{icons.close}</button>
        )}
        {!separator && !ready && <button className="action" onClick={() => (pluginOn(railPlugin(name) ?? "", values) ? showSettings(name) : turnOn(railPlugin(name)!))}>Turn it on</button>}
        {!separator && ready && (
          <Control
            definition={{ type: "boolean", label: `Show ${label}`, default: true, description: "" }}
            value={on}
            disabled={false}
            onChange={(next) => setInRail(name, next === true)}
          />
        )}
      </div>
    );
  };

  if (buttons.length === 0) return null;
  return (
    <div className={dragged === undefined ? undefined : "rail-dragging"}>
      <div className="rail-head">
        <h3>Icons</h3>
        <span className="count">{shown} of {buttons.length} shown</span>
        {!searching && (
          <>
            <button
              className="action"
              disabled={!values["rail.hidden"] && values["appearance.backgroundTasks"]}
              onClick={() => {
                update("rail.hidden", undefined);
                if (!values["appearance.backgroundTasks"]) setInRail(TASKS, true);
              }}
            >
              Show all
            </button>
            <button className="action" onClick={() => update("rail.order", undefined)}>Reset order</button>
          </>
        )}
      </div>
      {!searching && (
        <div className="rail-add">
          <span>Add</span>
          {separators.map(({ name, label, about, icon }) => (
            <button key={name} title={`${about}. Click to add it at the top, or drag it into place`} onPointerDown={(e) => press(e, name)} onClick={() => !moved.current && add(0, name)}>
              {icon}
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="group rail-list" ref={list}>
        {searching ? buttons.map(row) : order.map(row)}
      </div>
    </div>
  );
}
