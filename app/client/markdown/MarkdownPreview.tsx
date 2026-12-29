import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { useDeferredValue, useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import { readBytes } from "../backend";
import { imageType } from "../images";
import { useProject } from "../project";
import { renderMarkdown, target } from "./render";
import "./markdown.css";

/** Colors a fenced block once the grammar of its language has loaded. */
function color(code: HTMLElement) {
  const name = /language-(\S+)/.exec(code.className)?.[1];
  const found = name && LanguageDescription.matchLanguageName(languages, name, true);
  if (!found) return;
  found.load().then(({ language }) => {
    const text = code.textContent ?? "";
    const parts: (Node | string)[] = [];
    highlightCode(text, language.parser.parse(text), classHighlighter, (piece, classes) => {
      parts.push(classes ? Object.assign(document.createElement("span"), { className: classes, textContent: piece }) : piece);
    }, () => parts.push("\n"));
    code.replaceChildren(...parts);
  }, () => {});
}

type Props = {
  path: string;
  source: string;
  /** For an image that is not a file on disk. Absent leaves it to the file at `src`. */
  read?: (src: string) => Promise<ArrayBuffer> | undefined;
};

export function MarkdownPreview({ path, source, read }: Props) {
  const { root, openFile, openPreview } = useProject();
  const body = useRef<HTMLDivElement>(null);
  /** Local images already read, so typing does not make them blink. */
  const images = useRef(new Map<string, Promise<string>>());
  // Typing stays ahead of drawing a long document.
  const text = useDeferredValue(source);

  useEffect(() => () => images.current.forEach((url) => url.then(URL.revokeObjectURL, () => {})), []);

  useLayoutEffect(() => {
    const element = body.current!;
    element.innerHTML = renderMarkdown(text);
    for (const img of element.querySelectorAll("img")) {
      const src = img.dataset.src!;
      const to = target(src, path, root);
      if (src.startsWith("data:")) img.src = src;
      else if (to && "file" in to && imageType(to.file)) {
        let url = images.current.get(to.file);
        if (!url) {
          url = (read?.(src) ?? readBytes(to.file)).then((bytes) => URL.createObjectURL(new Blob([bytes], { type: imageType(to.file) })));
          images.current.set(to.file, url);
        }
        url.then((loaded) => (img.src = loaded), () => {});
      }
    }
    element.querySelectorAll<HTMLElement>("pre > code").forEach(color);
  }, [text, path, root]);

  // A link must never take the window away from the app.
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest("a");
    if (!link) return;
    event.preventDefault();
    if (event.type !== "click") return;
    const to = target(link.getAttribute("href") ?? "", path, root);
    if (!to) return;
    if ("web" in to) openPreview(to.web);
    else if ("file" in to) openFile(to.file);
    else body.current!.querySelector(`[id="${CSS.escape(to.anchor)}"]`)?.scrollIntoView();
  };

  return (
    <div className="markdown-preview" tabIndex={0}>
      <div ref={body} className="markdown-body" onClick={follow} onAuxClick={follow} />
    </div>
  );
}
