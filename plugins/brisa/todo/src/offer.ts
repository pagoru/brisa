import { scanTodos } from "./scan";
import type { PluginApis } from "@brisa/api";
import { readFile } from "@brisa/parts/backend";
import { allFiles } from "@brisa/parts/plugins/host/core";
import { shortOf } from "@brisa/parts/plugins/host/editor";

/** What this panel gives to other plugins: `brisa.plugins.use("todo")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["todo"] => ({
  list: async () => {
    const files = (await allFiles(root, false)).filter(({ size }) => size < 1_000_000);
    const found = await Promise.all(files.map(async ({ path }) =>
      scanTodos(path, await readFile(path).catch(() => "")).map(({ line, word, who, text }) => ({ path: shortOf(root, path), line, word, who, text }))
    ));
    return found.flat();
  },
});
