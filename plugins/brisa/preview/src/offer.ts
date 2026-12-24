import type { Asker, PluginApis, PreviewPage } from "@brisa/api";
import { fromBase64 } from "@brisa/parts/plugins/host/core";
import { problem } from "@brisa/parts/plugins/host/errors";
import { dockOf, steady } from "@brisa/parts/plugins/host/offering";
import { stateOf } from "@brisa/parts/plugins/host/state";
import { onPages, pageOf } from "@brisa/parts/preview/pageOf";
import { onServers, servers } from "@brisa/parts/preview/servers";
import { showPreview } from "@brisa/parts/project";

/** What this panel gives to other plugins: `brisa.plugins.use("preview")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => ({ need }: Asker): PluginApis["preview"] => {
  const page = () => {
    need("preview", "control");
    const it = pageOf(root);
    if (!it) throw problem("not-found", "Web Preview shows no page");
    return it;
  };
  const evaluate = async (code: string) => {
    const { result, exceptionDetails } = await page().send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw problem("failed", exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result?.value;
  };
  const waitFor = async (selector: string, seconds = 5) => {
    const until = Date.now() + seconds * 1000;
    while (!(await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`))) {
      if (Date.now() > until) throw problem("not-found", `There is no ${selector} in the page`);
      await new Promise((done) => setTimeout(done, 100));
    }
  };
  return {
    open: async (address) => showPreview(dockOf(root), address.startsWith("/") ? `${(servers(root)[0] ?? "http://localhost:3000/").replace(/\/$/, "")}${address}` : address),
    servers: stateOf(steady(() => servers(root)), onServers),
    ready: stateOf(() => !!pageOf(root), onPages),
    page: async () => await evaluate("({ url: location.href, title: document.title })") as PreviewPage,
    reload: async () => void (await page().send("Page.reload")),
    evaluate: async (code) => await evaluate(code) as never,
    screenshot: async () => fromBase64((await page().shoot()).data),
    waitFor,
    click: async (selector) => {
      await waitFor(selector);
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    },
    type: async (selector, text) => {
      await waitFor(selector);
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await page().send("Input.insertText", { text });
    },
    chrome: async (method, input) => await page().send(method, input),
  };
};
