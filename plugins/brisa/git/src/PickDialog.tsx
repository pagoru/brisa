/** A conflicted file with no lines to merge: both versions side by side, to keep one whole. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatSize } from "@brisa/parts/archive/tree";
import { createViewer } from "@brisa/parts/editor/viewer";
import { fileIcon, icons } from "@brisa/parts/icons";
import { imageType } from "@brisa/parts/images";
import { baseName } from "@brisa/parts/project";
import * as git from "@brisa/parts/git/api";
import "./merge.css";

type Props = {
  root: string;
  /** Relative to the repository. */
  path: string;
  file: git.ConflictFile;
  /** Headings of the columns. */
  left: string;
  right: string;
  /** Moves between files, in the title bar. */
  files?: ReactNode;
  /** Another file is on top. */
  hidden: boolean;
  onPick: (side: "ours" | "theirs") => void;
  onClose: () => void;
};

export function PickDialog({ root, path, file, left, right, files, hidden, onPick, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hidden) box.current!.focus();
  }, [hidden]);
  const why = file.ours === null && file.theirs === null
    ? "Deleted or renamed on both sides"
    : file.ours === null || file.theirs === null
    ? "Deleted on one side and changed on the other"
    : "Changed on both sides, with no lines to merge";
  const column = (side: "ours" | "theirs", heading: string, name: string) => (
    <Version root={root} path={path} file={file} side={side} heading={heading}>
      <button className="primary" onClick={() => onPick(side)}>
        Use {name}{file[side] === null ? " (delete the file)" : ""}
      </button>
    </Version>
  );
  return createPortal(
    <div className="scrim merge-scrim" style={{ visibility: hidden ? "hidden" : undefined }}>
      <div
        ref={box}
        tabIndex={-1}
        className="dialog merge merge-pick"
        role="dialog"
        aria-label={`Resolve ${path}`}
        onKeyDown={(e) => e.key === "Escape" && !(e.target as Element).closest(".cm-panels") && onClose()}
      >
        <div className="merge-title">
          {fileIcon(baseName(path))}
          <strong>Resolve {baseName(path)}</strong>
          <span className="hint">{why}</span>
          {files}
          <button className="merge-icon" title="Close" onClick={onClose}>{icons.close}</button>
        </div>
        <div className="pick-columns">
          {column("ours", left, "Left")}
          {column("theirs", right, "Right")}
        </div>
      </div>
    </div>,
    document.body,
  );
}

type VersionProps = Pick<Props, "root" | "path" | "file"> & { side: "ours" | "theirs"; heading: string; children: ReactNode };

function Version({ root, path, file, side, heading, children }: VersionProps) {
  const [url, setUrl] = useState("");
  const [shape, setShape] = useState("");
  /** Not an image after all, or one the webview cannot draw. */
  const [failed, setFailed] = useState(false);
  const text = file[side];
  const size = file[`${side}_size`];
  const type = file.binary || imageType(path) !== "image/svg+xml" ? imageType(path) : undefined;
  const image = type && text !== null && !failed;

  useEffect(() => {
    if (!image) return;
    let made = "";
    let stale = false;
    git.conflictBytes(root, path, side === "ours").then((bytes) => {
      if (!stale) setUrl(made = URL.createObjectURL(new Blob([bytes], { type })));
    }, () => !stale && setFailed(true));
    return () => {
      stale = true;
      URL.revokeObjectURL(made);
    };
  }, []);

  return (
    <section>
      <div className="merge-head" title={heading}>
        {icons.branch}
        <strong>{heading}</strong>
        <span className="hint">{[size !== null && formatSize(size), shape].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="pick-body">
        {text === null
          ? <div className="center">Deleted on this side</div>
          : image
          ? (
            <div className="image">
              {url && (
                <img
                  src={url}
                  alt={heading}
                  onLoad={(e) => setShape(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
                  onError={() => setFailed(true)}
                />
              )}
            </div>
          )
          : text === ""
          ? <div className="center">Empty file</div>
          : <Text path={path} text={text} plain={file.binary} />}
      </div>
      <div className="pick-foot">{children}</div>
    </section>
  );
}

/** Read-only, with the file's own colors when it is text. */
function Text({ path, text, plain }: { path: string; text: string; plain: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => (plain ? undefined : createViewer(host.current!, baseName(path), text)), []);
  return plain ? <pre className="pick-text">{text}</pre> : <div ref={host} className="fill" />;
}
