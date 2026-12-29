/**
 * Screenshots pasted into the box being written in. They show as thumbnails under it; in the text they are
 * Markdown links at its end, to files the core keeps until the issue is saved.
 */
import { useEffect, useState, type ClipboardEvent } from "react";
import { attempt } from "@brisa/parts/git/repo";
import { imageType } from "@brisa/parts/images";
import { issuesClipboardImage, issuesImage, issuesImageAdd } from "./api";

const TAIL = /(?:\n\n)?((?:!\[[^\]]*\]\(\.\.\/images\/[\w-]+\.\w+\)(?:\n|$))+)$/;

/** `../images/x.png` is `x.png`. */
export const imageName = (src: string) => /^\.\.\/images\/([\w-]+\.\w+)$/.exec(src)?.[1];

/** What is typed and the image links after it, kept exactly, so typing is not changed. */
export function split(value: string): { text: string; links: string[] } {
  const tail = TAIL.exec(value);
  return tail ? { text: value.slice(0, tail.index), links: tail[1].trim().split("\n") } : { text: value, links: [] };
}
export const join = (text: string, links: string[]) => (links.length ? `${text}\n\n${links.join("\n")}` : text);

const afterComma = (url: string) => url.slice(url.indexOf(",") + 1);
const base64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(afterComma(String(reader.result)));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Calls `add` with the link of each picture pasted. Text is pasted as text. */
export function pasteImages(root: string, e: ClipboardEvent, add: (link: string) => void) {
  const files = [...e.clipboardData.items].filter((i) => i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f) => f !== null);
  // WebKitGTK shows nothing at all for a picture.
  if (!files.length && e.clipboardData.types.length) return;
  e.preventDefault();
  e.stopPropagation();
  void attempt(root, "Could not add the image", async () => {
    const found = files.length
      ? await Promise.all(files.map(async (f) => ({ type: f.type, data: await base64(f) })))
      : [{ type: "image/png", data: await issuesClipboardImage() }];
    for (const { type, data } of found) {
      if (data) add(`![screenshot](../images/${await issuesImageAdd(root, `screenshot.${type.slice(6)}`, data)})`);
    }
  });
}

function Thumb({ root, name, onOpen, onRemove }: { root: string; name: string; onOpen: (url: string) => void; onRemove: () => void }) {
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
    <span className="issue-image">
      <button type="button" className="open" aria-label="Open image" onClick={() => url && onOpen(url)}>{url && <img src={url} alt="" />}</button>
      <button type="button" className="drop" title="Remove Image" aria-label="Remove image" onClick={onRemove}>×</button>
    </span>
  );
}

type BoxProps = {
  root: string;
  title: string;
  /** Text and links. A function gets what is there now, for a picture that arrives later. */
  value: string;
  onChange: (change: (value: string) => string) => void;
  rows: number;
  placeholder?: string;
  onFocus?: () => void;
};

/** A text box that takes screenshots with Ctrl+V. */
export function Box({ root, title, value, onChange, rows, placeholder, onFocus }: BoxProps) {
  const [big, setBig] = useState("");
  const { text, links } = split(value);
  const add = (link: string) => onChange((now) => join(split(now).text, [...split(now).links, link]));
  return (
    <div className="issue-box" onPaste={(e) => pasteImages(root, e, add)}>
      <label>
        {title}
        <textarea rows={rows} placeholder={placeholder} value={text} onFocus={onFocus} onChange={(e) => onChange((now) => join(e.target.value, split(now).links))} />
      </label>
      {!!links.length && (
        <div className="issue-images">
          {links.map((link, at) => {
            const name = link.slice(link.lastIndexOf("/") + 1, -1);
            return <Thumb key={`${at} ${name}`} root={root} name={name} onOpen={setBig} onRemove={() => onChange((now) => join(split(now).text, split(now).links.filter((_, i) => i !== at)))} />;
          })}
        </div>
      )}
      {big && <div className="issue-big" onClick={() => setBig("")}><img src={big} alt="" /></div>}
    </div>
  );
}
