import type { Asker, HttpAnswer, HttpRequest, OutgoingRequest, PluginApis } from "@brisa/api";
import { readFile } from "@brisa/parts/backend";
import { httpSend, type Result } from "@brisa/parts/http/api";
import { isHttpFile, parseHttp } from "@brisa/parts/http/parse";
import { chooseEnvironment, chosenEnvironment, CHOSEN, environments, prepareAt, waysOut } from "@brisa/parts/http/store";
import { environmentNames, type Outgoing } from "@brisa/parts/http/variables";
import { allFiles } from "@brisa/parts/plugins/host/core";
import { shortOf } from "@brisa/parts/plugins/host/editor";
import { problem } from "@brisa/parts/plugins/host/errors";
import { hears, insideOf, plainly } from "@brisa/parts/plugins/host/offering";
import { stateOf } from "@brisa/parts/plugins/host/state";

const textOf = (body: Outgoing["body"]) => body.map((part) => ("text" in part ? part.text : "")).join("");
const answerOf = ({ entry, body }: Result): HttpAnswer => {
  if (!entry.response) throw problem("failed", entry.error ?? "There was no answer");
  return { url: entry.response.url, status: entry.response.status, headers: entry.response.headers, body, time: entry.took };
};

/** What this panel gives to other plugins: `brisa.plugins.use("http")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => ({ own }: Asker): PluginApis["http"] => {
  const goes = async (path: string, request: Outgoing) =>
    answerOf(await plainly(httpSend({ root, key: crypto.randomUUID(), file: path, name: "", log: false, request: await waysOut(root, request) })));
  let names: string[] = [];
  const look = async () => void (names = environmentNames(await environments(root, `${root}/a.http`)));
  void look().catch(() => {});
  return {
    requests: async () => {
      const files = (await allFiles(root, false)).filter(({ path }) => isHttpFile(path));
      const found = await Promise.all(files.map(async ({ path }) =>
        parseHttp(await readFile(path).catch(() => "")).requests.map(({ name, title, method, url, start }): HttpRequest => ({ name: name || title || undefined, method, url, path: shortOf(root, path), line: start }))
      ));
      return found.flat();
    },
    send: async (it) => {
      if (!("path" in it)) return goes("", { method: it.method, url: it.url, headers: Object.entries(it.headers ?? {}), body: it.body ? [{ text: it.body }] : [], redirect: true });
      const path = insideOf(root, it.path);
      return goes(path, await plainly(prepareAt(root, path, await readFile(path), it.line)));
    },
    environment: stateOf(() => chosenEnvironment(root, names) || undefined, hears(CHOSEN), (name) => chooseEnvironment(root, name ?? "")),
    before: (change) => {
      const way = async (at: string, request: Outgoing): Promise<Outgoing> => {
        if (at !== root) return request;
        const { method, url, headers }: OutgoingRequest = await change({ method: request.method, url: request.url, headers: request.headers, text: textOf(request.body) });
        return { ...request, method, url, headers };
      };
      waysOut.all.add(way);
      return own(() => void waysOut.all.delete(way));
    },
  };
};
