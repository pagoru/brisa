import { DEVTOOLS_CONNECTED } from "./DevtoolsCard";
import { lastTarget, onTyping } from "@brisa/parts/typing";
import { invoke } from "@brisa/parts/invoke";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { isMod } from "@brisa/parts/keys";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { loading, useProject } from "@brisa/parts/project";
import { openPage, type Page } from "@brisa/parts/preview/cdp";
import { BUTTONS, keyEvent, modifiers } from "@brisa/parts/preview/input";
import { frameBlob } from "@brisa/parts/preview/frame";
import { keepPage } from "@brisa/parts/preview/pageOf";
import { pointer } from "@brisa/parts/preview/pointer";
import { around, changedBox, inPage, type Part } from "@brisa/parts/preview/changed";
import { sameShape } from "@brisa/parts/preview/shots";
import { ackDelay, atRest } from "@brisa/parts/preview/stream";
import script from "./page.js?raw";
import { onSettings, setting } from "@brisa/parts/settings/store";
import { frameLog, frameLogOn } from "@brisa/parts/preview/frameLog";
import type { Theme } from "@brisa/parts/preview/screens";

/** What the card does with a screen from outside. */
export type Handle = {
  page: string;
  follow: (to: [number, number]) => void;
  /** Moves through the page's history: -1 goes back, 1 forward. */
  step: (by: number) => void;
  /** Whether there is a page to go back or forward to. */
  history: () => Promise<{ back: boolean; forward: boolean; url: string }>;
};

type List = { left: number; top: number; width: number; selected: number; options: { label: string; disabled: boolean }[]; context: number };
type Dialog = { type: string; message: string; defaultPrompt?: string };

type Props = {
  url: string;
  /** Counts reloads. */
  load: number;
  /** The page's size in CSS pixels, or 0 to fill the box. */
  width: number;
  height: number;
  scale: number;
  theme: Theme;
  handle: (handle: Handle | null) => void;
  /** The mouse or keyboard was used here. */
  touched: () => void;
  scrolled: (to: [number, number]) => void;
  /** A file path in the page was clicked, such as in an error overlay. Column from 1. */
  openPath: (path: string, line?: number, column?: number) => void;
  failed: (reason: string) => void;
  /** The page moved to another address, so the history changed. */
  navigated: () => void;
  /** Opens the Devtools card for this screen and resolves when it is ready for a selection. */
  devtools: () => Promise<void>;
};

const SELECTED = `(() => {
  const it = document.activeElement;
  return typeof it?.selectionStart === "number" ? it.value.slice(it.selectionStart, it.selectionEnd) : String(getSelection());
})()`;

/** Links go to the system browser. Only web and mail links. */
const openOutside = (url: string) => void invoke("open_url", { url }).catch(() => {});

/** How much smaller the pictures are that only tell what changed. */
const SMALL = 4;
/** A bigger share of the page than this is no faster as a part. */
const PART = 0.25;
/** So many changes with less than this between them, without the mouse or keys: the page moves by itself. A caret blinks slower. */
const MOVING = 8;
const MOVING_MS = 300;

const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;

/** Headless Chrome is always light, so System is told what this window prefers. */
const scheme = (theme: string) => (theme === "system" ? (dark() ? "dark" : "light") : theme);

/** A page drawn by the installed Chrome: its frames on a canvas, and input sent back to it. */
export function ChromeScreen(props: Props) {
  const { url, load, theme } = props;
  const { root } = useProject();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const keys = useRef<HTMLTextAreaElement>(null);
  const [page, setPage] = useState<Page>();
  /** Counts browsers: a new page is opened if Chrome goes away. */
  const [browser, setBrowser] = useState(0);
  /** The screen's pixel ratio: it changes when the window moves to another display or the app is zoomed. */
  const [ratio, setRatio] = useState(devicePixelRatio);
  const [measured, setMeasured] = useState({ width: 0, height: 0 });
  /** The box size seen at the last safety check: it must be the same twice before the page follows it. */
  const measuredLive = useRef({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [cursor, setCursor] = useState("default");
  const [list, setList] = useState<List>();
  const [dialog, setDialog] = useState<Dialog>();
  /** The pixel ratio of the picture on the canvas. */
  const shown = useRef<{ ratio: number }>(undefined);
  const [answer, setAnswer] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  /** The link under the pointer, shown like a browser's status bar. */
  const [link, setLink] = useState("");
  /** Screencast state, kept out of React so frames never cause a render. */
  const cast = useRef<{ run: boolean; on: boolean; visible: boolean; typing: boolean; /** At rest: small pictures say what changes, and only that part is taken. Else every picture is whole. */ parts: boolean; size?: { width: number; height: number }; settle?: () => void; whole?: () => void }>(
    { run: true, on: false, visible: true, typing: false, parts: false },
  );
  /** When the mouse or a key was last used here. */
  const input = useRef(-Infinity);
  // The page's events arrive outside React, so they read the latest callbacks from here.
  const latest = useRef({ ...props, size: { width: 0, height: 0 } });

  const wantedWidth = props.width || Math.round(measured.width);
  const wantedHeight = props.height || Math.round(measured.height);
  // While a card is dragged larger or smaller, the page keeps its size until the drag rests.
  const [size, setSize] = useState({ width: wantedWidth, height: wantedHeight });
  useEffect(() => {
    let timer = 0;
    const apply = () => {
      // Parked in the stash or in the middle of a view switch the box is not its real size: wait for it to settle.
      const el = box.current;
      // Back from the stash the box may still have the parked size for a moment: the page only follows a size the box has.
      const unsettled = !props.width && !!el && size.width > 0 && (Math.abs(el.clientWidth - wantedWidth) > 1 || Math.abs(el.clientHeight - wantedHeight) > 1);
      if (size.width && (el?.closest("[data-stashed]") || loading.on || unsettled)) timer = window.setTimeout(apply, 40);
      else setSize({ width: wantedWidth, height: wantedHeight });
    };
    timer = window.setTimeout(apply, size.width ? 150 : 0);
    return () => clearTimeout(timer);
  }, [wantedWidth, wantedHeight]);
  // Safety net: if the box rests at a size other than the page's (a missed layout event), match it, so no strip stays uncovered.
  useEffect(() => {
    if (props.width) return;
    const timer = window.setInterval(() => {
      const el = box.current;
      if (!el || !el.clientWidth || el.closest("[data-stashed]") || loading.on) return;
      const next = { width: el.clientWidth, height: el.clientHeight };
      if (next.width === size.width && next.height === size.height) return;
      if (next.width === measuredLive.current.width && next.height === measuredLive.current.height) setSize(next);
      measuredLive.current = next;
    }, 300);
    return () => clearInterval(timer);
  }, [size.width, size.height, props.width]);
  const { width, height } = size;
  latest.current = { ...props, size };

  useEffect(() => {
    const query = matchMedia(`(resolution: ${ratio}dppx)`);
    const changed = () => setRatio(devicePixelRatio);
    query.addEventListener("change", changed, { once: true });
    return () => query.removeEventListener("change", changed);
  }, [ratio]);

  const send = (method: string, params?: object) => void page?.send(method, params).catch(() => {});

  useEffect(() => {
    // A box parked in the stash has another size than the shown card: the page never follows it, so nothing resizes on return.
    const resize = new ResizeObserver(([entry]) => entry.contentRect.width && !box.current?.closest("[data-stashed]") && setMeasured(entry.contentRect));
    resize.observe(box.current!);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    let opened: Page | undefined;
    let gone = false;
    let forget: (() => void) | undefined;
    let last = "";
    let still: number | undefined;
    let drawn = 0;
    let lastFrame = 0;
    const small = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    /** The last small picture, and the part of the page that changed since it was last taken. */
    let before: ImageData | undefined;
    let part: Part | undefined;
    let taking = false;
    let scroll = [0, 0];
    let alone = 0;
    let changed = 0;
    /** A change can have come in a picture that was skipped. */
    let lost = false;
    cast.current.whole = () => byParts(false);
    const byParts = (on: boolean) => {
      const it = cast.current;
      before = part = undefined;
      alone = 0;
      if (it.parts === on) return;
      it.parts = on;
      if (it.on) void opened?.send("Page.stopScreencast").catch(() => {});
      it.on = false;
      syncLatest.current();
    };
    // Pictures decode off the main thread, in their own time: an older one must not cover a newer one.
    const draw = async (type: string, data: string | ImageBitmap) => {
      const order = ++drawn;
      const image = typeof data === "string" ? await createImageBitmap(frameBlob(type, data)) : data;
      const to = canvas.current;
      // One of the size before a resize would be stretched: the next one, or the exact picture at rest, has the new size.
      const fits = !!to && sameShape(image, to);
      if (frameLogOn() && to) {
        const css = to.getBoundingClientRect();
        frameLog(`${type} bitmap ${image.width}x${image.height} canvas ${to.width}x${to.height} css ${css.width.toFixed(1)}x${css.height.toFixed(1)} dpr ${devicePixelRatio} ${order !== drawn ? "skipped (older)" : fits ? "drawn" : "skipped (old size)"}`);
      }
      if (to && fits && order === drawn) to.getContext("2d")!.drawImage(image, 0, 0, to.width, to.height);
      image.close();
    };
    /** Draws the part that changed. Another change meanwhile waits for its end, together with those after it. */
    const take = async (again = false) => {
      if (taking || !part) return;
      const [it, [left, top]] = [part, scroll];
      part = undefined;
      taking = true;
      lost = false;
      const order = drawn;
      let done = false;
      try {
        const shot = await opened!.shootPart({ ...it, x: it.x + left, y: it.y + top });
        const image = await createImageBitmap(frameBlob("png", shot.data));
        const to = canvas.current;
        // Not when a whole picture came meanwhile, or the page has another place by now.
        if (to && order === drawn && scroll[0] === left && scroll[1] === top) {
          drawn++;
          const k = to.width / latest.current.size.width;
          to.getContext("2d")!.drawImage(image, Math.round(it.x * k), Math.round(it.y * k));
          done = true;
        }
        image.close();
      } catch {
        // As a part that was not drawn.
      } finally {
        taking = false;
        // What came while this was taken is most often in the same place: once more is enough to have it.
        if (done && lost && !again) part = around(part, it);
        // The exact picture at rest makes up for the others.
        if (!done || lost) {
          lost = true;
          settle();
        }
        void take(done && !again);
      }
    };
    /** The width of a small picture. One that was on its way when the pictures changed has the other size. */
    const smallWidth = () => Math.round((cast.current.size?.width ?? 0) / SMALL);
    /** Looks for what changed in a small picture. */
    const compare = (image: ImageBitmap, metadata: { scrollOffsetX?: number; scrollOffsetY?: number } = {}) => {
      const { width, height } = image;
      if (small.canvas.width !== width || small.canvas.height !== height) {
        Object.assign(small.canvas, { width, height });
        before = undefined;
      }
      small.drawImage(image, 0, 0);
      image.close();
      const last = before;
      before = small.getImageData(0, 0, width, height);
      scroll = [metadata.scrollOffsetX ?? 0, metadata.scrollOffsetY ?? 0];
      const box = last && changedBox(last, before);
      if (!box) return;
      const size = latest.current.size;
      part = around(part, inPage(box, { width, height }, size));
      const time = performance.now();
      alone = atRest(time, input.current) && time - changed < MOVING_MS ? alone + 1 : 0;
      changed = time;
      if (part.width * part.height > size.width * size.height * PART || alone > MOVING) return byParts(false);
      void take();
    };
    const picture = async (params: any) => {
      // While Chrome takes a part, it sends pictures of only that part.
      const { deviceWidth, deviceHeight } = params.metadata ?? {};
      const { width, height } = latest.current.size;
      if (deviceWidth && (Math.abs(deviceWidth - width) > 1 || Math.abs(deviceHeight - height) > 1)) {
        lost = true;
        return params.bitmap?.close();
      }
      const image: ImageBitmap = params.bitmap ?? await createImageBitmap(frameBlob("png", params.data));
      const isSmall = image.width <= smallWidth() + 1;
      if (cast.current.parts && isSmall) compare(image, params.metadata);
      else if (isSmall) image.close();
      else await draw("png", image);
    };
    /** Once the page rests, an exact picture replaces the last one, which can be scaled or not the newest. */
    const settle = (tries = 0) => {
      clearTimeout(still);
      still = window.setTimeout(() => {
        if (!cast.current.run) return;
        if (!atRest(performance.now(), input.current)) return settle(tries);
        const order = drawn;
        lost = false;
        // During a page change the screenshot can fail or be overtaken by a frame, and a still page sends no more frames:
        // try again, or the last compressed picture stays on screen.
        const again = () => { if (!gone && tries < 6) settle(tries + 1); };
        void opened?.shoot()
          .then((shot) => {
            if (order !== drawn) return again();
            void draw("png", shot.data).catch(() => {});
            if (cast.current.parts) return;
            byParts(true);
            // What changed between this picture and the first small one.
            settle();
          })
          .catch(again);
      }, tries ? 400 : 250);
    };
    cast.current.settle = () => settle();
    const event = (method: string, params: any) => {
      if (method === "Page.screencastFrame") {
        const wait = ackDelay(performance.now(), lastFrame, input.current, setting("preview.maxFps"));
        lastFrame = performance.now() + wait;
        const ack = () => void opened?.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {});
        if (wait > 1) setTimeout(ack, wait);
        else ack();
        if (frameLogOn()) frameLog(`screencast frame page ${params.metadata?.deviceWidth}x${params.metadata?.deviceHeight} scale ${params.metadata?.pageScaleFactor}${params.data === last || params.same ? " (same)" : ""}`);
        // From the worker the picture arrives decoded, as `bitmap`.
        if (params.same || params.data === last || !cast.current.run) return params.bitmap?.close();
        if (!params.bitmap) last = params.data;
        void picture(params).catch(() => {});
        // Once the page rests, an exact screenshot replaces the last frame. Parts are exact already, so a caret that blinks takes none.
        if (!cast.current.parts || lost || !atRest(performance.now(), input.current)) settle();
      } else if (method === "Page.domContentEventFired") {
        setReady(true);
      } else if (method === "Page.frameNavigated" || method === "Page.navigatedWithinDocument" || method === "Page.loadEventFired") {
        frameLog(method);
        if (method !== "Page.loadEventFired") latest.current.navigated();
        // Moving between pages (also inside a single-page app) ends with a compressed frame: replace it once the page rests.
        settle();
      } else if (method === "Page.javascriptDialogOpening") {
        if (params.type === "beforeunload") void opened?.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
        else {
          setAnswer(params.defaultPrompt ?? "");
          setDialog(params);
        }
      } else if (method === "Runtime.bindingCalled") {
        const message = JSON.parse(params.payload);
        if (message.link !== undefined) setLink(message.link);
        if (message.external) openOutside(message.external);
        if (message.cursor) setCursor(message.cursor);
        if (message.select) setList({ ...message.select, context: params.executionContextId });
        if (message.open) latest.current.openPath(message.open.path, message.open.line, message.open.column);
        if (message.scroll) latest.current.scrolled(message.scroll);
      } else if (method === "Page.windowOpen") {
        openOutside(params.url);
      } else if (method === "closed") {
        setPage(undefined);
        setBrowser((n) => n + 1);
      }
    };
    void (async () => {
      opened = await openPage(event, root);
      if (gone) return opened.close();
      await opened.send("Page.enable");
      await opened.send("Runtime.enable");
      await opened.send("Runtime.addBinding", { name: "brisaSend", executionContextName: "brisa" });
      await opened.send("Page.addScriptToEvaluateOnNewDocument", { source: script, worldName: "brisa" });
      // Without it, a page in the background shows no caret and no focus rings.
      await opened.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      // Set before the first navigation, so the page never paints in the wrong theme.
      await opened.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme(latest.current.theme) }] });
      if (gone) return;
      const it = opened;
      setPage(it);
      forget = keepPage(root, it);
      latest.current.handle({
        page: it.id,
        step: (by) =>
          void it.send("Page.getNavigationHistory").then((h: { currentIndex: number; entries: { id: number }[] }) => {
            const to = h.entries[h.currentIndex + by];
            return to && it.send("Page.navigateToHistoryEntry", { entryId: to.id });
          }).catch(() => {}),
        history: () =>
          it.send("Page.getNavigationHistory").then(
            (h: { currentIndex: number; entries: { url: string }[] }) => ({
              back: h.currentIndex > 0,
              forward: h.currentIndex < h.entries.length - 1,
              url: h.entries[h.currentIndex]?.url ?? "",
            }),
            () => ({ back: false, forward: false, url: "" }),
          ),
        follow: ([x, y]) =>
          void it.send("Runtime.evaluate", {
            expression: `(() => {
              const page = document.scrollingElement || document.documentElement;
              scrollTo({ left: ${Number(x)} * (page.scrollWidth - innerWidth), top: ${Number(y)} * (page.scrollHeight - innerHeight), behavior: "instant" });
            })()`,
          }).catch(() => {}),
      });
    })().catch((error) => !gone && latest.current.failed(String(error.message ?? error)));
    return () => {
      gone = true;
      clearTimeout(still);
      latest.current.handle(null);
      forget?.();
      opened?.close();
    };
  }, [browser]);

  // These run in this order, so the size and theme are set before the page is asked for.
  // A layout effect, so the canvas never shows its old bitmap stretched to a new size for even one paint.
  useLayoutEffect(() => {
    if (!page || !width || !height) return;
    const to = canvas.current!;
    // Resizing a canvas wipes it, so the last picture is kept and put back until a new frame arrives.
    const keep = document.createElement("canvas");
    keep.width = to.width;
    keep.height = to.height;
    if (to.width && to.height) keep.getContext("2d")!.drawImage(to, 0, 0);
    const old = shown.current;
    to.width = Math.round(width * ratio);
    to.height = Math.round(height * ratio);
    // The old picture keeps its own size and place instead of being stretched to the new size,
    // so nothing moves or rescales until the page's frame at the new size arrives.
    if (keep.width && keep.height) {
      const k = old ? ratio / old.ratio : 1;
      to.getContext("2d")!.drawImage(keep, 0, 0, keep.width * k, keep.height * k);
    }
    shown.current = { ratio };
    frameLog(`resize: page ${width}x${height} dpr ${ratio}, canvas ${to.width}x${to.height}`);
    page.resize(() => {
      // The whole picture of the new size comes first.
      cast.current.whole?.();
      send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: ratio, mobile: false });
      // The size change can reset the emulated theme, so it is set again.
      showTheme();
      cast.current.size = { width: Math.round(width * ratio), height: Math.round(height * ratio) };
      // A screencast that is already running keeps the size it started with, and sends frames at that old size.
      // Stop it, so the start below takes the new size.
      if (cast.current.on) send("Page.stopScreencast");
      cast.current.on = false;
      syncLatest.current();
      // Replace the kept picture with a sharp one even if the page sends nothing.
      cast.current.settle?.();
    });
  }, [page, width, height, ratio]);

  const syncLatest = useRef(syncCast);
  syncLatest.current = syncCast;
  /** Runs the screencast only while the preview is on screen and nobody is typing elsewhere. */
  function syncCast() {
    const it = cast.current;
    const run = it.visible && !it.typing;
    it.run = run;
    if (!page || !it.size) return;
    if (run === it.on) return;
    it.on = run;
    // Always PNG: Chrome's JPEG has half the color detail at any quality, which dulls colored text.
    const by = it.parts ? SMALL : 1;
    if (run) send("Page.startScreencast", { format: "png", maxWidth: Math.round(it.size.width / by), maxHeight: Math.round(it.size.height / by) });
    else send("Page.stopScreencast");
  }
  useEffect(() => {
    const it = cast.current;
    const update = () => syncLatest.current();
    // A preview parked in the stash is hidden by style, which the observer does not see: it stops the stream there.
    const parked = () => !!box.current?.closest("[data-stashed]");
    let inView = true;
    let wasParked = parked();
    // Back from the stash the box is laid out again a moment later: measure it then, as no size event is taken while parked.
    const measure = () => {
      const el = box.current;
      if (el?.clientWidth && !parked()) setMeasured({ width: el.clientWidth, height: el.clientHeight });
    };
    const apply = () => {
      if (wasParked && !parked()) [0, 50, 150, 400].forEach((ms) => setTimeout(measure, ms));
      wasParked = parked();
      const wasVisible = it.visible;
      it.visible = inView && !document.hidden && !parked();
      update();
      if (it.visible && !wasVisible) it.settle?.();
    };
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      apply();
    });
    seen.observe(box.current!);
    const stash = new MutationObserver(apply);
    stash.observe(document.body, { attributes: true, attributeFilter: ["data-stashed"], subtree: true });
    const hidden = apply;
    // Typing in the editor, a terminal or anywhere else outside this screen pauses the stream.
    // The shared typing signal decides when it starts and stops, see typing.ts.
    const typing = onTyping((on) => {
      const outside = on && !box.current?.contains(lastTarget() as Node);
      const next = outside && setting("preview.pauseWhileTyping");
      if (it.typing === next) return;
      it.typing = next;
      update();
    });
    // A changed quality or pause setting applies right away.
    const changed = onSettings(() => {
      it.on = false;
      send("Page.stopScreencast");
      update();
    });
    document.addEventListener("visibilitychange", hidden);
    return () => {
      seen.disconnect();
      stash.disconnect();
      changed();
      typing();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [page]);

  function showTheme() {
    const value = scheme(theme);
    send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
  }
  useEffect(showTheme, [page, theme]);
  // Opening Devtools attaches another client that clears the emulated theme.
  useEffect(() => {
    window.addEventListener(DEVTOOLS_CONNECTED, showTheme);
    return () => window.removeEventListener(DEVTOOLS_CONNECTED, showTheme);
  });

  useEffect(() => {
    setList(undefined);
    showTheme();
    send("Page.navigate", { url });
  }, [page, url, load]);

  /** Where the pointer is, in the page's pixels. */
  const at = (e: { clientX: number; clientY: number }) => {
    const bounds = canvas.current!.getBoundingClientRect();
    return { x: (e.clientX - bounds.left) * width / bounds.width, y: (e.clientY - bounds.top) * height / bounds.height };
  };
  const turns = useMemo(() => page && pointer((event) => page.send("Input.dispatchMouseEvent", event)), [page]);
  const mouse = (type: string, e: MouseEvent | globalThis.MouseEvent) => {
    input.current = performance.now();
    turns?.[type === "mouseMoved" ? "follow" : "press"]({
      type,
      ...at(e),
      modifiers: modifiers(e),
      button: type === "mouseMoved" ? (e.buttons & 1 ? "left" : "none") : BUTTONS[e.button] ?? "none",
      buttons: e.buttons,
      clickCount: type === "mouseMoved" ? 0 : e.detail,
    });
  };

  const down = (e: MouseEvent) => {
    e.preventDefault();
    keys.current!.focus({ preventScroll: true });
    props.touched();
    setList(undefined);
    frameLog("mouse down");
    // The keys go here from now on: the stream does not wait for the end of a pause made for typing elsewhere.
    cast.current.typing = false;
    syncCast();
    mouse("mousePressed", e);
    // Released anywhere, so that a drag can end outside the screen.
    addEventListener("mouseup", (up) => mouse("mouseReleased", up), { once: true });
  };

  const key = (type: "keyDown" | "keyUp", e: KeyboardEvent) => {
    // A dead key or an input method is composing: the text arrives when it is done.
    if (e.nativeEvent.isComposing || e.key === "Dead" || e.keyCode === 229) return;
    const altGraph = e.getModifierState("AltGraph");
    const shortcut = !altGraph && isMod(e) ? e.key.toLowerCase() : "";
    // Left to the text area, whose paste event has the clipboard.
    if (shortcut === "v") return;
    e.preventDefault();
    input.current = performance.now();
    props.touched();
    if (type === "keyDown" && (shortcut === "c" || shortcut === "x")) {
      void page?.send("Runtime.evaluate", { expression: SELECTED, returnByValue: true }).then(async ({ result }) => {
        if (!result.value) return;
        await writeText(result.value);
        if (shortcut === "x") send("Runtime.evaluate", { expression: `document.execCommand("delete")` });
      }).catch(() => {});
      return;
    }
    if (type === "keyDown" && !e.repeat && !altGraph && (e.key === "F5" || (isMod(e) && shortcut === "r"))) {
      send("Page.reload", { ignoreCache: e.shiftKey });
      return;
    }
    send("Input.dispatchKeyEvent", keyEvent(type, e, altGraph));
  };

  const insert = (text: string) => {
    input.current = performance.now();
    if (text) send("Input.insertText", { text });
    keys.current!.value = "";
  };

  const reply = (accept: boolean) => {
    send("Page.handleJavaScriptDialog", { accept, promptText: answer });
    setDialog(undefined);
  };

  /**
   * Selects the element at a point of the page in the Devtools card. The element is picked first: opening the
   * card resizes the preview, so the point can be somewhere else once the tools are up. `inspect` is only heard by
   * a Devtools page that is already connected, so it is asked again while the tools settle.
   */
  const inspectAt = async (px: number, py: number) => {
    if (!page) return;
    const KEY = "__brisaInspect";
    try {
      await page.send("Runtime.evaluate", {
        expression: `Object.defineProperty(window, "${KEY}", { value: document.elementFromPoint(${Math.round(px)}, ${Math.round(py)}), configurable: true })`,
      });
      await props.devtools();
      for (const wait of [0, 600, 1500]) {
        await new Promise((r) => setTimeout(r, wait));
        await page.send("Runtime.evaluate", { expression: `inspect(window.${KEY})`, includeCommandLineAPI: true });
      }
    } catch { /* The page went away: nothing to select. */ }
    page.send("Runtime.evaluate", { expression: `delete window.${KEY}` }).catch(() => {});
  };

  /** Right click: the page gets the click, then the card's own menu opens. */
  const openMenu = async (e: MouseEvent) => {
    e.preventDefault();
    const { x: px, y: py } = at(e);
    const { clientX, clientY } = e;
    setList(undefined);
    let index = 0;
    let target: { id: number }[] = [];
    try {
      const history = await page!.send("Page.getNavigationHistory");
      index = history.currentIndex;
      target = history.entries;
    } catch { /* The menu still works without history. */ }
    const entries = target.length;
    const go = (to: number) => target[to] && send("Page.navigateToHistoryEntry", { entryId: target[to].id });
    const href = link;
    setMenu({
      x: clientX,
      y: clientY,
      items: [
        { label: "Back", disabled: index <= 0, run: () => go(index - 1) },
        { label: "Forward", disabled: index >= entries - 1, run: () => go(index + 1) },
        ...(href ? [{ label: "Open link in browser", run: () => openOutside(href) }, "separator" as const] : []),
        { label: "Reload", run: () => send("Page.reload") },
        { label: "Hard reload", hint: "Ignores the cache", run: () => send("Page.reload", { ignoreCache: true }) },
        "separator",
        {
          label: "Inspect element",
          run: () => void inspectAt(px, py),
        },
      ],
    });
  };

  const { scale } = props;
  return (
    <div
      ref={box}
      className="preview-chrome"
      style={props.width ? { width: props.width * scale, height: props.height * scale } : { width: "100%", height: "100%" }}
    >
      <canvas
        ref={canvas}
        className={ready ? "ready" : ""}
        // Filling the box, the canvas keeps the page's size, so a box that changes first never stretches the picture.
        style={props.width || !width ? { cursor } : { cursor, width, height }}
        onMouseDown={down}
        // Opening Chrome's DevTools drops the theme: it is set again when the pointer returns.
        onMouseEnter={showTheme}
        onMouseMove={(e) => mouse("mouseMoved", e)}
        onWheel={(e) => {
          props.touched();
          setList(undefined);
          cast.current.whole?.();
          const unit = e.deltaMode === 1 ? 40 : 1;
          input.current = performance.now();
          turns?.follow({ type: "mouseWheel", ...at(e), modifiers: modifiers(e), deltaX: e.deltaX * unit, deltaY: e.deltaY * unit });
        }}
        onContextMenu={(e) => void openMenu(e)}
      />
      <textarea
        ref={keys}
        aria-label="Web preview keyboard"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onKeyDown={(e) => key("keyDown", e)}
        onKeyUp={(e) => key("keyUp", e)}
        onCompositionEnd={(e) => insert(e.data)}
        // Text that came without a key, such as from an emoji picker.
        onInput={(e) => !(e.nativeEvent as InputEvent).isComposing && insert(e.currentTarget.value)}
        onPaste={(e) => {
          e.preventDefault();
          insert(e.clipboardData.getData("text"));
        }}
      />
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {link && <div className="preview-link" title={link}>{link}</div>}
      {list && (
        <div className="preview-list" role="listbox" style={{ left: list.left * scale, top: list.top * scale, minWidth: list.width * scale }}>
          {list.options.map((option, i) => (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={i === list.selected}
              className={i === list.selected ? "on" : ""}
              disabled={option.disabled}
              onClick={() => {
                send("Runtime.evaluate", { expression: `brisaPick(${i})`, contextId: list.context });
                setList(undefined);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
      {dialog && (
        <form
          className="preview-dialog"
          onSubmit={(e) => {
            e.preventDefault();
            reply(true);
          }}
        >
          <p>{dialog.message}</p>
          {dialog.type === "prompt" && <input value={answer} autoFocus onChange={(e) => setAnswer(e.target.value)} />}
          <div>
            {dialog.type !== "alert" && <button type="button" onClick={() => reply(false)}>Cancel</button>}
            <button type="submit">OK</button>
          </div>
        </form>
      )}
    </div>
  );
}
