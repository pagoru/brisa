/** Formats a file with its language server. */
import { applyTextEdits, placeOf, type TextEdit } from "./convert";
import type { Server } from "./servers";
import { onProblems, sessionOf, statusOf } from "./session";

/** A save waits for the answer, so a server that hangs must not hold it. */
const PATIENCE = 10_000;
/** How long the problems of a text the server just got may take. */
const PROBLEMS = 1500;

export type Request = {
  root: string;
  path: string;
  text: string;
  range?: { from: number; to: number };
  indent: { tabSize: number; insertSpaces: boolean };
  asked: boolean;
};

/** `missing` is why nothing can format the file. */
export type Formatted = { text: string } | { missing: string };

const lines = (text: string) => text.replace(/\r\n?/g, "\n");

/** The next time the server tells the problems of `path`, or after a while without any. */
const problemsTold = (root: string, path: string) => {
  let stop = () => {};
  const told = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, PROBLEMS);
    const unfollow = onProblems((where, file) => where === root && file === path && resolve());
    stop = () => (clearTimeout(timer), unfollow());
  });
  return { told, stop };
};

/** The formatted text, or `missing`: why this server cannot format it. */
export async function formatWithServer(server: Server, { root, path, text, range, indent, asked }: Request, patience = PATIENCE): Promise<Formatted> {
  const session = sessionOf(root, server);
  const { state } = statusOf(root, server.id);
  if (state === "off") return { missing: `This file is formatted by its language server, which is turned off in Settings > Languages > ${server.id === "php" ? "PHP" : "Lua"}.` };
  if (!session) return { missing: `This file is formatted by its language server, which starts in projects with ${server.manifests.join(", ")}.` };
  if (state === "starting") return { missing: `${server.name} is still starting. Format again when it is ready.` };
  if (state === "stopped") return { missing: `${server.name}, which formats this file, is not running. ${server.install}` };
  if (!session.formats[range ? "range" : "file"]) {
    return { missing: range && session.formats.file ? `${server.name} cannot format only a selection. Clear the selection to format the file.` : `${server.name} cannot format files.` };
  }
  const known = session.files.get(path)?.sent;
  const problems = problemsTold(root, path);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const options = { ...indent, trimTrailingWhitespace: true, insertFinalNewline: true };
    const place = range && { start: placeOf(text, range.from), end: placeOf(text, range.to) };
    const edits = await Promise.race([
      session.ask<TextEdit[] | null>(path, `textDocument/${range ? "rangeFormatting" : "formatting"}`, { options, ...(place && { range: place }) }),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${server.name} took too long to format this file.`)), patience))),
    ]);
    // The answer is about the text it has, which another editor of the same file may have changed.
    const sent = session.files.get(path)?.sent;
    if (sent !== undefined && lines(sent) !== lines(text)) return { missing: "This file changed while it was formatted. Format it again." };
    if (edits?.length) return { text: applyTextEdits(text, edits) };
    // Nothing to do looks the same as a text it cannot read. A save does not wait to find out.
    if (asked && sent !== known) await problems.told;
    const broken = server.isSyntax && session.found.get(path)?.find(server.isSyntax);
    if (broken) throw new Error(`Not formatted: line ${broken.range.start.line + 1} has a syntax error. ${broken.message}`);
    return { text };
  } finally {
    clearTimeout(timer);
    problems.stop();
  }
}
