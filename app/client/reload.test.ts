import { assertEquals } from "jsr:@std/assert@1";
import { type Buffer, buffers } from "./editor/buffers";
import { reloadFromDisk } from "./reload";

/** Open files with what is typed in them, over a disk. A file the disk lacks cannot be read. */
function setup(open: Record<string, { root?: string; dirty?: boolean }>, disk: string[], answer = true) {
  const log: string[] = [];
  buffers.clear();
  for (const [path, { root = "/p", dirty = false }] of Object.entries(open)) {
    buffers.set(path, {
      root,
      dirty: () => dirty,
      settled: () => Promise.resolve(),
      reload: () => disk.includes(path) ? Promise.resolve(void log.push(`reload ${path}`)) : Promise.reject("gone"),
    } as unknown as Buffer);
  }
  const use = {
    ask: (text: string) => (log.push(`ask ${text.split("\n").length}`), Promise.resolve(answer)),
    message: (text: string) => Promise.resolve(void log.push(`message ${text}`)),
    relist: () => Promise.resolve(void log.push("relist")),
    exists: (path: string) => Promise.resolve(path.endsWith("binary")),
    close: (_: unknown, path: string) => log.push(`close ${path}`),
    changed: (root: string) => log.push(`changed ${root}`),
  };
  return { log, reload: (...paths: string[]) => reloadFromDisk("/p", {} as never, paths, use as never) };
}

Deno.test("reloads the open files of a folder, and no others", async () => {
  const { log, reload } = setup({ "/p/src/a": {}, "/p/src2/b": {}, "/q/src/a": { root: "/q" } }, ["/p/src/a", "/p/src2/b", "/q/src/a"]);
  await reload("/p/src");
  assertEquals(log, ["reload /p/src/a", "relist", "changed /p"]);
});

Deno.test("asks once before losing edits, and does nothing on Cancel", async () => {
  const files = { "/p/a": { dirty: true }, "/p/b": { dirty: true }, "/p/c": {} };
  const no = setup(files, Object.keys(files), false);
  await no.reload("/p");
  assertEquals(no.log, ["ask 4"]);
  const yes = setup(files, Object.keys(files));
  await yes.reload("/p");
  assertEquals(yes.log, ["ask 4", "reload /p/a", "reload /p/b", "reload /p/c", "relist", "changed /p"]);
});

Deno.test("closes the tab of a file that is gone, but not with edits in it or when it cannot be read", async () => {
  const { log, reload } = setup({ "/p/gone": {}, "/p/typed": { dirty: true }, "/p/binary": {} }, []);
  await reload("/p");
  assertEquals(log, ["ask 1", "close /p/gone", "relist", "changed /p", "message typed: gone\nbinary: gone"]);
});
