import type { Asker, PluginApis, UsageNow } from "@brisa/api";
import { stateOf } from "@brisa/parts/plugins/host/state";
import { onUsage, usageNow } from "@brisa/parts/usage/store";

/** What this panel gives to other plugins: `brisa.plugins.use("usage")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => ({ own }: Asker): PluginApis["usage"] => {
  let from: unknown, now: UsageNow | undefined;
  return {
    now: stateOf(() => {
      const { machine, samples } = usageNow() ?? {}, last = samples?.at(-1);
      // The same object until there is a new sample, or a component would draw for ever.
      if (last === from) return now;
      from = last;
      now = last && machine && { cpu: last.cpu.all, gpu: last.gpus.find((it) => it)?.all, memory: last.memory.all, memoryTotal: machine.memory, disk: last.disk.all };
      return now;
    }, (changed) => own(onUsage(changed))),
  };
};
