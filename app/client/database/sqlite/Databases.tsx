/** Opens another SQLite file. What was opened is kept on this computer, not in the project. */
import { open } from "@tauri-apps/plugin-dialog";
import { liteChoose } from "./api";
import { fail } from "../krv/use";

export async function openFileOf(id: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open an SQLite database", filters: [{ name: "SQLite", extensions: ["db", "sqlite", "sqlite3", "db3"] }] });
  if (path) await liteChoose(id, { path: String(path) }).then((c) => onChoose(c.id), fail);
}
