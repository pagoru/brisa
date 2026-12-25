import { track } from "../../../background";
import { allServers, portOf } from "../../../preview/servers";
import type { Net } from "../../api/brisa";
import { downloadUrl, fetchUrl, fromBase64, stopFetch, toBase64 } from "../core";
import { asked, problem } from "../errors";
import { through } from "../hooks";
import { owned } from "../registry";
import type { Context } from "./context";
import { createPaths } from "./paths";

/** As browsers do, more than this is a loop. */
const HOPS = 20;
const LEADS = [301, 302, 303, 307, 308];

export function createNet(context: Context, dataFolder: string): Net {
  const { run, need } = context, { root } = run;
  const full = createPaths(context, dataFolder);
  const allowed = (address: string) => {
    const url = URL.canParse(address) ? new URL(address) : undefined;
    if (!url || !/^https?:$/.test(url.protocol)) throw problem("failed", `“${address}” is no web address`);
    need("net", url.hostname);
    return url.href;
  };

  /** One request. It ends when it is stopped, and with the plugin. */
  const once = async (url: string, method: string, headers: [string, string][], body?: string, signal?: AbortSignal | null) => {
    const key = crypto.randomUUID();
    let done = false, refuse = () => {};
    const off = owned(run, () => void (done || stopFetch(key)));
    const stopped = new Promise<never>((_, fail) => (refuse = () => (off(), fail(problem("cancelled", "It was stopped")))));
    signal?.addEventListener("abort", refuse, { once: true });
    try {
      return await Promise.race([asked(fetchUrl(key, url, method, headers, body)).finally(() => (done = true)), stopped]);
    } finally {
      signal?.removeEventListener("abort", refuse);
      if (done) off();
    }
  };

  const ask = async (address: string, init: RequestInit = {}): Promise<Response> => {
    const request = new Request(allowed(address), { ...init, signal: undefined });
    let { method } = request;
    const headers = [...new Headers(init.headers)];
    // The browser's own Request leaves some out, and adds the type of a form.
    for (const [name, value] of request.headers) if (!headers.some(([other]) => other === name)) headers.push([name, value]);
    let body = init.body === undefined || init.body === null ? undefined : toBase64(new Uint8Array(await request.arrayBuffer()));
    let url = address;
    for (let hop = 0; hop < HOPS; hop++) {
      if (init.signal?.aborted) throw problem("cancelled", "It was stopped");
      const answer = await once(url, method, headers, body, init.signal);
      const next = LEADS.includes(answer.status) && answer.headers.find(([name]) => name === "location")?.[1];
      if (next && init.redirect !== "manual") {
        const to = allowed(new URL(next, url).href);
        // What is only for one address does not go to another.
        if (new URL(to).origin !== new URL(url).origin) headers.splice(0, headers.length, ...headers.filter(([name]) => !/^(authorization|cookie)$/i.test(name)));
        if (answer.status === 303 || (answer.status < 303 && method === "POST")) [method, body] = ["GET", undefined];
        url = to;
        continue;
      }
      const empty = [101, 204, 205, 304].includes(answer.status) || method === "HEAD";
      const response = new Response(empty ? null : fromBase64(answer.body), { status: answer.status, headers: answer.headers.filter(([name]) => name !== "content-encoding") });
      Object.defineProperty(response, "url", { value: url });
      return response;
    }
    throw problem("failed", `${address} leads in circles`);
  };

  return {
    fetch: (url, init) => (allowed(url), through(root, "net.fetch", ask, url, init)),
    download: async (address, path, { sha256 } = {}) => {
      const to = await full(path, "write");
      await track(`Downloading ${to.split("/").pop()}`, async (task) => {
        let url: string | null = allowed(address);
        for (let hop = 0; url; hop++) {
          if (hop === HOPS) throw problem("failed", `${address} leads in circles`);
          const next: string | null = await asked(downloadUrl(url, to, sha256, (done, whole) => whole && task.update({ done, total: whole })));
          url = next && allowed(next);
        }
      });
    },
    ports: async () => (allServers().get(root) ?? []).flatMap(({ url, source }) => {
      const port = Number(portOf(url));
      return port ? [{ port, program: source ?? "" }] : [];
    }),
  };
}
