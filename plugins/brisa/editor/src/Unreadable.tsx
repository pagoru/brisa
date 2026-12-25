/** In place of the editor when a file cannot be shown as text. */
import { revealPath } from "@brisa/parts/backend";
import { SHOW_DATABASE } from "@brisa/parts/project";
import { update } from "@brisa/parts/settings/store";

const SQLITE = /\.(sqlite3?|db3?)$/i;

export function Unreadable({ reason, path, inZip }: { reason: string; path: string; inZip: boolean }) {
  // Not an error: databases, fonts and programs are just not text. Any other reason is.
  if (!reason.includes("Not a UTF-8 text file")) return <div className="center error">{reason}</div>;
  const openDatabase = () => {
    // SQLite is off until it is asked for, as every kind of database.
    update("database.sqlite.enabled", true);
    dispatchEvent(new CustomEvent(SHOW_DATABASE, { detail: `file:${path}` }));
  };
  return (
    <div className="center">
      <span>This file is not text, so Brisa cannot show it.</span>
      {!inZip && (
        <span className="unreadable-buttons">
          {SQLITE.test(path) && <button className="secondary" onClick={openDatabase}>Open in the Database Panel</button>}
          <button className="secondary" onClick={() => void revealPath(path)}>Reveal in File Manager</button>
        </span>
      )}
    </div>
  );
}
