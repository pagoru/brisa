import type { Hunk } from "./api";

/**
 * The file as it was before the changes: the text on disk with each hunk's added lines swapped for
 * its removed ones. The diff comes from the same text, so nothing else has to be read from git.
 */
export function originalText(working: string, hunks: Hunk[]): string {
  const crlf = working.includes("\r\n");
  const text = working.replace(/\r\n/g, "\n");
  const ends = text.endsWith("\n");
  const lines = (ends ? text.slice(0, -1) : text).split("\n");
  if (text === "") lines.length = 0;
  const result: string[] = [];
  let at = 0;
  let ended = ends;
  for (const hunk of [...hunks].sort((a, b) => a.new_start - b.new_start)) {
    const content = hunk.lines.filter((l) => l[0] !== "\\");
    const now = content.filter((l) => l[0] !== "-").length;
    // A hunk with no lines on the new side starts after the line `new_start`.
    const before = now === 0 ? hunk.new_start : hunk.new_start - 1;
    while (at < before && at < lines.length) result.push(lines[at++]);
    hunk.lines.forEach((line, i) => {
      if (line[0] === "\\") {
        // "No newline at end of file" after a line of the old side.
        ended = hunk.lines[i - 1]?.[0] === "+";
        return;
      }
      if (line[0] === "+") at++;
      else {
        if (line[0] === " ") at++;
        result.push(line.slice(1));
      }
    });
  }
  while (at < lines.length) result.push(lines[at++]);
  const body = result.join("\n") + (result.length > 0 && ended ? "\n" : "");
  return crlf ? body.replace(/\n/g, "\r\n") : body;
}
