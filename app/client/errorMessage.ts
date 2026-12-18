/** Long errors of other programs, made readable. */

/** Without the codes that color it in a terminal. */
export const plainText = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n?/g, "\n").trim();

/**
 * The line that says what went wrong: the first one. Node prints the source line before its error, and that can
 * be a whole minified file, so a line that names an error wins.
 */
export function firstLine(text: string) {
  const lines = plainText(text).split("\n").map((line) => line.trim()).filter(Boolean);
  const named = lines.find((line) => line.length < 500 && /^(error|fatal|uncaught|panic|thread '|[\w.]*(Error|Exception)\b)/i.test(line));
  return named ?? lines[0] ?? "";
}
