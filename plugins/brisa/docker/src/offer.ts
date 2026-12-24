import { containers, logsCommand, serviceNames, services } from "./compose";
import type { PluginApis } from "@brisa/api";
import { composeAction, composeContainers, composeFiles, composeServices } from "@brisa/parts/backend";
import { track } from "@brisa/parts/background";
import { shortOf } from "@brisa/parts/plugins/host/editor";
import { problem } from "@brisa/parts/plugins/host/errors";
import { dockOf, fullOf, plainly } from "@brisa/parts/plugins/host/offering";
import { newTerminal } from "@brisa/parts/project";

/** What this panel gives to other plugins: `brisa.plugins.use("docker")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["docker"] => {
  const list = async () => {
    const files = await plainly(composeFiles(root));
    const all = await Promise.all(files.map(async (file) => {
      const [names, found] = await Promise.all([composeServices(file).then(serviceNames), composeContainers(file).then(containers)]);
      return services(names, found).map(({ name, state, health }) => ({ name, state, health: health || undefined, file: shortOf(root, file) }));
    }));
    return all.flat();
  };
  const act = (action: "up" | "stop" | "restart") => async (service: string) => {
    const it = (await plainly(list())).find(({ name }) => name === service);
    if (!it) throw problem("not-found", `There is no service “${service}”`);
    await plainly(track(`${action} ${service}`, () => composeAction(fullOf(root, it.file), action, service), { key: `docker:${it.file}\n${service}` }));
  };
  return {
    services: () => plainly(list()),
    up: act("up"), stop: act("stop"), restart: act("restart"),
    logs: async (service) => {
      const it = (await plainly(list())).find(({ name }) => name === service);
      const command = it && logsCommand(fullOf(root, it.file), service);
      if (command) newTerminal(dockOf(root), { name: `Logs ${service}`, command, cwd: root });
    },
  };
};
