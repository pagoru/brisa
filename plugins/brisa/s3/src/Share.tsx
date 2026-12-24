/** A signed link: to get a file, or to let somebody upload one, without keys. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { failure, said } from "@brisa/parts/database/format";
import { definition } from "@brisa/parts/settings/schema";
import { setting } from "@brisa/parts/settings/store";
import { share, type Connection } from "./api";
import { nameOf, when } from "./format";

export function Share({ c, bucket, name, upload, onClose }: { c: Connection; bucket: string; name: string; upload: boolean; onClose: () => void }) {
  const times = (definition("s3.linkTime") as { options: Record<string, string> }).options;
  const [seconds, setSeconds] = useState<string>(setting("s3.linkTime"));
  const [saves, setSaves] = useState(false);
  const [file, setFile] = useState("upload.zip");
  const [made, setMade] = useState<Awaited<ReturnType<typeof share>>>();
  const [error, setError] = useState(""), [copied, setCopied] = useState(false);
  const key = upload ? name + file : name;
  useEffect(() => {
    let gone = false;
    setCopied(false);
    if (upload && !file.trim()) return setMade(undefined);
    void share(c.id, bucket, key, Number(seconds), upload, saves).then((m) => !gone && (setMade(m), setError("")), (e) => !gone && setError(said(failure(e))));
    return () => void (gone = true);
  }, [seconds, saves, key]);
  const text = upload && made ? `curl -T ${file} "${made.url}"` : made?.url ?? "";
  const copy = () => void navigator.clipboard.writeText(text).then(() => setCopied(true));
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog s3-share" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => (e.preventDefault(), copy())}>
        <strong>{upload ? `Link to upload to ${name || bucket}` : `Share ${nameOf(name)}`}</strong>
        <span className="hint">{upload ? "Whoever has it can put one file there, with this name." : "Whoever has it can get the file, also from a private bucket."}</span>
        {upload && <label>Name <input value={file} spellCheck={false} onChange={(e) => setFile(e.target.value)} /></label>}
        <label>Works for <select autoFocus value={seconds} onChange={(e) => setSeconds(e.target.value)}>{Object.entries(times).map(([s, label]) => <option key={s} value={s}>{label}</option>)}</select></label>
        {!upload && <label className="krv-way"><input type="checkbox" checked={saves} onChange={(e) => setSaves(e.target.checked)} /><span>Download it, in place of showing it in the browser</span></label>}
        {error ? <div className="db-error krv-error">{error}</div> : <textarea readOnly rows={7} aria-label="Link" value={text} onFocus={(e) => e.currentTarget.select()} />}
        {made && <span className="hint">Until {when(made.until)}.{made.early ? " Your sign-in ends then, and the link with it." : " It cannot be taken back before, except by changing the key."}</span>}
        <div className="buttons"><button type="button" onClick={onClose}>Close</button><button className="primary" disabled={!made}>{copied ? "Copied" : upload ? "Copy Command" : "Copy Link"}</button></div>
      </form>
    </div>,
    document.body,
  );
}
