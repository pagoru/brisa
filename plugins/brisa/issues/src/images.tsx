/** Images of an issue being written: picked, pasted or dropped, they are kept by the core and linked in the text. */
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type SyntheticEvent } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readImage } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { readBytes } from "@brisa/parts/backend";
import { attempt } from "@brisa/parts/git/repo";
import { imageType } from "@brisa/parts/images";
import { icons } from "@brisa/parts/icons";
import { issuesImage, issuesImageAdd } from "./api";

const KINDS = ["png", "jpg", "jpeg", "gif", "webp"];
const LINK = /!\[[^\]]*\]\(\.\.\/images\/([\w-]+\.\w+)\)/g;

/** `../images/x.png` is `x.png`. */
export const imageName = (src: string) => /^\.\.\/images\/([\w-]+\.\w+)$/.exec(src)?.[1];
export const linked = (text: string) => [...new Set([...text.matchAll(LINK)].map((m) => m[1]))];
export const without = (text: string, name: string) =>
  text.replace(new RegExp(`!\\[[^\\]]*\\]\\(\\.\\./images/${name.replace(".", "\\.")}\\)\\n?`, "g"), "");

/** On lines of their own, where the caret was. */
export function insert(text: string, at: number, links: string) {
  const before = text.slice(0, at), after = text.slice(at);
  const head = !before ? "" : before.endsWith("\n") ? before : `${before}\n`;
  return `${head}${links}${after && !after.startsWith("\n") ? "\n" : ""}${after}`;
}

type Source = { name: string; read: () => Promise<Blob | ArrayBuffer> };

const base64 = (data: Blob | ArrayBuffer) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([data]));
  });

const fromFiles = (files: Iterable<File>): Source[] =>
  [...files].filter((f) => f.type.startsWith("image/")).map((f) => ({ name: f.name || `image.${f.type.slice(6)}`, read: async () => f }));
const fromPaths = (paths: string[]): Source[] =>
  paths.filter((p) => KINDS.includes(p.split(".").pop()!.toLowerCase())).map((p) => ({ name: p.split(/[\\/]/).pop()!, read: () => readBytes(p) }));

/** WebKit does not always hand a copied picture to the page, so it is asked from the system. */
async function fromClipboard(): Promise<Blob | null> {
  const image = await readImage().catch(() => null);
  if (!image) return null;
  const { width, height } = await image.size();
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(await image.rgba()), width, height), 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** `change` edits the text images go into, `text` is that text now. */
export function useImages(root: string, text: string, change: (edit: (text: string) => string) => void) {
  const zone = useRef<HTMLElement | null>(null);
  const caret = useRef<number>(undefined);
  const [busy, setBusy] = useState(false);
  const editing = useRef({ text, change });
  editing.current = { text, change };

  const add = async (sources: Source[]) => {
    if (!sources.length) return;
    setBusy(true);
    await attempt(root, "Could not add the image", async () => {
      const links: string[] = [];
      for (const source of sources) {
        const name = await issuesImageAdd(root, source.name, await base64(await source.read()));
        links.push(`![${source.name.replace(/\.\w+$/, "").replace(/[[\]]/g, "")}](../images/${name})`);
      }
      editing.current.change((now) => insert(now, Math.min(caret.current ?? now.length, now.length), links.join("\n")));
      caret.current = undefined;
    });
    setBusy(false);
  };
  const run = useRef(add);
  run.current = add;

  // On Linux and macOS the window takes drops itself, and gives paths. Elsewhere the page gets files.
  useEffect(() => {
    let off = () => {}, gone = false;
    try {
      void getCurrentWebview()
        .onDragDropEvent(({ payload: p }) => {
          if (p.type !== "drop" || !zone.current?.isConnected) return;
          const dpr = window.devicePixelRatio || 1;
          if (zone.current.contains(document.elementFromPoint(p.position.x / dpr, p.position.y / dpr))) void run.current(fromPaths(p.paths));
        })
        .then((fn) => (gone ? fn() : (off = fn)))
        .catch(() => {});
    } catch {
      // No window to listen to, as in a browser.
    }
    return () => {
      gone = true;
      off();
    };
  }, []);

  const pick = async () => {
    const paths = await open({ multiple: true, filters: [{ name: "Images", extensions: KINDS }] });
    if (paths) await add(fromPaths([paths].flat()));
  };

  return {
    busy,
    pick,
    remove: (name: string) => editing.current.change((now) => without(now, name)),
    zone: {
      ref: (element: HTMLElement | null) => void (zone.current = element),
      onDragOver: (e: DragEvent) => e.dataTransfer.types.includes("Files") && e.preventDefault(),
      onDrop: (e: DragEvent) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void add(fromFiles(e.dataTransfer.files));
      },
    },
    field: {
      onSelect: (e: SyntheticEvent) => void (caret.current = (e.target as HTMLTextAreaElement).selectionStart),
      onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
        const files = fromFiles(e.clipboardData.files);
        // Text is pasted as text.
        if (!files.length && e.clipboardData.types.includes("text/plain")) return;
        caret.current = e.currentTarget.selectionStart;
        if (files.length) {
          e.preventDefault();
          void add(files);
        } else {
          void fromClipboard().then((blob) => blob && add([{ name: "pasted.png", read: async () => blob }]));
        }
      },
    },
  };
}

function Thumb({ root, name, onRemove }: { root: string; name: string; onRemove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let made = "", gone = false;
    issuesImage(root, name).then((bytes) => {
      if (!gone) setUrl((made = URL.createObjectURL(new Blob([bytes], { type: imageType(name) }))));
    }, () => {});
    return () => {
      gone = true;
      URL.revokeObjectURL(made);
    };
  }, [root, name]);
  return (
    <span className="issue-image" title={name}>
      {url && <img src={url} alt={name} />}
      <button type="button" title="Remove Image" aria-label={`Remove ${name}`} onClick={onRemove}>×</button>
    </span>
  );
}

type Images = Pick<ReturnType<typeof useImages>, "busy" | "pick" | "remove">;

export function ImageBar({ root, images, text }: { root: string; images: Images; text: string }) {
  return (
    <div className="issue-images">
      <button type="button" disabled={images.busy} onClick={() => void images.pick()}>
        {icons.plus} {images.busy ? "Adding…" : "Add Image"}
      </button>
      {linked(text).map((name) => <Thumb key={name} root={root} name={name} onRemove={() => images.remove(name)} />)}
      <span className="hint">or paste or drop one</span>
    </div>
  );
}
