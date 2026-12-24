/** Formats an editor with the formatter of its file: one of a plugin, or the one the core chooses (app/core/src/format/mod.rs). */
import { downloadFormatter, formatText } from "../backend";
import { startTask } from "../background";
import { formatWithServer, type Formatted, type Request } from "../lsp/format";
import { serverFor } from "../lsp/servers";
import { formatAny, formattersOn } from "../plugins/format";
import { formatInto, type Editor } from "./format";

function download() {
  const task = startTask("Downloading Prettier", { key: "format:prettier", retry: download });
  downloadFormatter((detail) => task.update({ detail })).then(
    () => task.done(),
    (e) => task.fail(String(e)),
  );
}

async function format(request: Request): Promise<Formatted> {
  const { root, path, text, range, asked } = request;
  const answer = await formatText(root, path, text, range, asked, formattersOn(path));
  if (answer.kind === "text") return answer;
  if (answer.kind === "missing") return { missing: answer.why };
  if (answer.kind === "server") return formatWithServer(serverFor(path)!, request);
  // A save must not start a download, nor any of the two wait for one.
  if (asked) download();
  return { missing: "Brisa is downloading Prettier, which formats this file. Format it again when that is done." };
}

/** What to tell the user, as `formatInto` returns it. */
export const formatEditor = (editor: Editor, root: string, path: string, asked: boolean) =>
  formatInto(editor, root, path, asked, (request) => formatAny(request, format));
