/** The text of open files, which counts instead of what is on disk. */
export class Overlays extends Map<string, { text: string; version: number }> {
  /**
   * One count for all files, never started again. TypeScript compares versions, not text: a file that was closed
   * and opened again with other text must not get a version it had before, or the answers are about the old text.
   */
  private last = 0;

  write(path: string, text: string) {
    if (this.get(path)?.text !== text) this.set(path, { text, version: ++this.last });
  }
}
