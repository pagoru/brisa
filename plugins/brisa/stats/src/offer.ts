import { byFormat, type FileStat } from "./data";
import type { PluginApis } from "@brisa/api";
import { invoke } from "@brisa/parts/invoke";

/** What this panel gives to other plugins: `brisa.plugins.use("stats")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["stats"] => ({
  count: async () => byFormat(await invoke<FileStat[]>("stats_files", { root })).map(({ format, files, lines, size }) => ({ language: format, files, lines, size })),
});
