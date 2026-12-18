/** A look inside a zip or tar: its tree, and the selected file. Text in a zip can be edited and saved. */
import { useEffect, useMemo, useRef, useState } from "react";
import { archiveList, archiveRead, archiveStamp, archiveWrite, type Listing } from "../backend";
import { createViewer } from "../editor/viewer";
import { chevron, fileIcon, folderIcon } from "../icons";
import { isMod } from "../keys";
import { imageType } from "../images";
import { baseName } from "../project";
import { asText, buildTree, countFiles, formatSize, openAtFirst, type Item, type Node } from "./tree";
import "./archive.css";

export function ArchiveView({ path }: { path: string }) {
  const [listing, setListing] = useState<Listing & { stamp: string }>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(new Set<string>());
  const [selected, setSelected] = useState<Node>();
  // Edited text by entry name, until it is saved.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let stamp = "";
    let disposed = false;
    const load = async () => {
      try {
        const next = await archiveStamp(path);
        // The project changes often; the archive is only read again when it did.
        if (next === stamp) return;
        const first = !stamp;
        stamp = next;
        const found = await archiveList(path);
        if (disposed || stamp !== next) return;
        setListing({ ...found, stamp: next });
        if (first) setOpen(new Set(openAtFirst(buildTree(found.items))));
        setSelected(undefined);
        setError("");
      } catch (e) {
        if (!disposed) setError(String(e));
      }
    };
    load();
    window.addEventListener("brisa:fs", load);
    return () => {
      disposed = true;
      window.removeEventListener("brisa:fs", load);
    };
  }, [path]);

  const names = Object.keys(edits);
  const save = async () => {
    if (!listing || !names.length || saving) return;
    setSaving(true);
    try {
      await archiveWrite(path, listing.stamp, names.map((name) => ({ name, text: edits[name] })));
      setEdits({});
      setFailure("");
    } catch (e) {
      setFailure(String(e));
    }
    setSaving(false);
  };

  const tree = useMemo(() => listing && buildTree(listing.items), [listing]);

  if (error) return <div className="fill"><div className="center error">{error}</div></div>;
  if (!listing || !tree) return <div className="fill"><div className="center">Reading {baseName(path)}…</div></div>;

  const click = (node: Node) => {
    if (node.item) return setSelected(node);
    const next = new Set(open);
    if (!next.delete(node.key)) next.add(node.key);
    setOpen(next);
  };

  const rows = (node: Node, depth: number): React.ReactNode =>
    node.children.map((child) => (
      <div key={child.key}>
        <div
          className={selected?.key === child.key ? "row selected" : "row"}
          style={{ paddingLeft: `calc(${4 + depth * 14}px * var(--ui-scale))` }}
          onClick={() => click(child)}
        >
          <span className="chevron">{!child.item && chevron(open.has(child.key))}</span>
          {child.item ? fileIcon(child.name) : folderIcon(false)}
          <span className="name">{child.name}</span>
          <span className="size">{formatSize(child.size)}</span>
        </div>
        {!child.item && open.has(child.key) && rows(child, depth + 1)}
      </div>
    ));

  const files = countFiles(tree);
  return (
    <div
      className="fill archive"
      onKeyDownCapture={(e) => {
        if (isMod(e) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="tree">
        <div className="hint summary">
          {files} {files === 1 ? "file" : "files"}, {formatSize(tree.size)} unpacked
          {listing.more && ". Only the first part is listed"}
        </div>
        {rows(tree, 0)}
      </div>
      <div className="archive-file">
        {listing.editable && (
          <div className="archive-save">
            {failure && <span className="error" title={failure}>{failure}</span>}
            <button disabled={!names.length || saving} onClick={save}>
              {saving ? "Saving…" : names.length ? `Save ${names.length} ${names.length === 1 ? "file" : "files"}` : "Save"}
            </button>
          </div>
        )}
        {selected?.item
          ? (
            <EntryView
              key={`${listing.stamp}/${selected.key}`}
              path={path}
              item={selected.item}
              name={selected.name}
              edited={edits[selected.item.name]}
              onEdit={listing.editable ? (text) => setEdits((all) => ({ ...all, [selected.item!.name]: text })) : undefined}
            />
          )
          : <div className="center">Pick a file to preview it</div>}
      </div>
    </div>
  );
}

type Content = { image: string } | { text: string } | { note: string };

function EntryView(
  { path, item, name, edited, onEdit }: {
    path: string;
    item: Item;
    name: string;
    edited?: string;
    onEdit?: (text: string) => void;
  },
) {
  const [content, setContent] = useState<Content>();

  useEffect(() => {
    let url = "";
    let disposed = false;
    if (edited !== undefined) return setContent({ text: edited });
    archiveRead(path, item.index, item.name).then((bytes) => {
      if (disposed) return;
      // An SVG is shown too: as an image it cannot run anything.
      const type = imageType(name);
      if (type) return setContent({ image: (url = URL.createObjectURL(new Blob([bytes], { type }))) });
      const text = asText(bytes);
      setContent(text === null ? { note: "No preview for this kind of file" } : { text });
    }, (e) => !disposed && setContent({ note: String(e) }));
    return () => {
      disposed = true;
      URL.revokeObjectURL(url);
    };
  }, []);

  if (!content) return <div className="center">Reading…</div>;
  if ("note" in content) return <div className="center">{content.note}</div>;
  if ("image" in content) return <div className="image"><img src={content.image} alt={name} /></div>;
  return <TextView name={name} text={content.text} onChange={onEdit} />;
}

function TextView({ name, text, onChange }: { name: string; text: string; onChange?: (text: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  // The editor keeps its own text while typing, so only the entry changing makes a new one.
  useEffect(() => createViewer(host.current!, name, text, onChange), [name]);
  return <div ref={host} className="fill" />;
}
