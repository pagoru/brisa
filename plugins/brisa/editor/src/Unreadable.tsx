/** In place of the editor when a file cannot be shown as text. */
import { revealPath } from "@brisa/parts/backend";

export function Unreadable({ reason, path, inZip }: { reason: string; path: string; inZip: boolean }) {
  // Not an error: databases, fonts and programs are just not text. Any other reason is.
  if (!reason.includes("Not a UTF-8 text file")) return <div className="center error">{reason}</div>;
  return (
    <div className="center">
      <span>This file is not text, so Brisa cannot show it.</span>
      {!inZip && <button className="secondary" onClick={() => void revealPath(path)}>Reveal in File Manager</button>}
    </div>
  );
}
