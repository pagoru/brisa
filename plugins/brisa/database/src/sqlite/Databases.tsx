/** Opens another SQLite file. What was opened is kept on this computer, not in the project. */
import { open } from "@tauri-apps/plugin-dialog";
import { liteChoose } from "./api";
import { fail } from "./use";

/** Asks for a file, and opens it. Any name: many have no extension. */
export async function openFileOf(root: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open an SQLite database" });
  if (path) await liteChoose(root, String(path)).then(onChoose, fail);
}
