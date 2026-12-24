/**
 * What Brisa's own panels offer to plugins: `brisa.plugins.use("docker")` and the like. docs/plugins/panels has them.
 * Each one calls what the panel itself calls, so it works with the panel closed too.
 */
import type { HttpAnswer, HttpRequest, Issue, OutgoingRequest, PreviewPage, S3Place, UsageNow } from "../api/brisa";
import { composeAction, composeContainers, composeFiles, composeServices, githubStatus, readFile } from "../../backend";
import { track } from "../../background";
import { dbConnections, dbOpen, dbOpened, dbQuery } from "../../database/api";
import { addQuery, openTable } from "../../database/cards";
import { failure, said } from "../../database/format";
import { ask } from "../../dialog";
import { containers, logsCommand, serviceNames, services } from "../../docker/compose";
import { cleanFolder, readFolder, saveFolder } from "../../find/folder";
import { overview } from "../../git/api";
import { httpSend, type Result } from "../../http/api";
import { isHttpFile, parseHttp } from "../../http/parse";
import { chooseEnvironment, chosenEnvironment, CHOSEN, environments, prepareAt, waysOut } from "../../http/store";
import { environmentNames, type Outgoing } from "../../http/variables";
import { invoke } from "../../invoke";
import { issuesCreate, issuesRead, issuesUpdate } from "../../issues/api";
import { githubRepo } from "../../issues/github";
import { CLOSED, parseIssue, parseTemplate, setField, write } from "../../issues/parse";
import { onPages, pageOf } from "../../preview/pageOf";
import { onServers, servers } from "../../preview/servers";
import { newTerminal, showGit, showHistory, showIssues, showPreview } from "../../project";
import * as s3 from "../../s3/api";
import { byFormat, type FileStat } from "../../stats/data";
import { scanTodos } from "../../todo/scan";
import { onUsage, usageNow } from "../../usage/store";
import { isWorkflow, latestRuns, projectRuns, runWorkflow } from "../../workflows";
import { offerOwn } from "./brisa/app";
import { allFiles, fromBase64, toBase64 } from "./core";
import { asProblem, problem } from "./errors";
import { shortOf } from "./editor";
import { projectOf } from "./projects";
import { owned, reportError } from "./registry";
import { stateOf } from "./state";

const dockOf = (root: string) => {
  const open = projectOf(root);
  if (!open) throw problem("cancelled", "The project is closed");
  return open.dock;
};
const fullOf = (root: string, path: string) => (/^([a-z]:)?[\\/]/i.test(path) ? path : `${root}/${path}`);
const hears = (name: string) => (changed: () => void) => {
  window.addEventListener(name, changed);
  return () => window.removeEventListener(name, changed);
};
/** Gives the same list as before while what is in it did not change, as a component that follows it needs. */
const steady = <T,>(read: () => T[]) => {
  let last: T[] = [];
  return () => {
    const now = read();
    if (now.length !== last.length || now.some((it, i) => it !== last[i])) last = now;
    return last;
  };
};
/** The commands of a panel fail with things of their own. */
const plainly = <T,>(answer: Promise<T>): Promise<T> => answer.catch((error) => {
  throw typeof error === "object" && error && "kind" in error ? problem("failed", said(failure(error))) : asProblem(error);
});

offerOwn("project", ({ run: { root } }) => ({
  folder: stateOf(() => readFolder(root) || undefined, hears("brisa:search-folder"), (folder) => saveFolder(root, cleanFolder(folder ?? ""))),
}));

offerOwn("changes", ({ run: { root } }) => ({
  message: stateOf(() => localStorage.getItem(`brisa.commit:${root}`) ?? "", hears("brisa:commit-message"), (text) => {
    localStorage.setItem(`brisa.commit:${root}`, text);
    window.dispatchEvent(new Event("brisa:commit-message"));
  }),
  open: async () => showGit(dockOf(root), "changes"),
}));

offerOwn("log", ({ run: { root } }) => ({
  open: async () => showGit(dockOf(root), "log"),
  history: async (path) => showHistory(dockOf(root), fullOf(root, path)),
}));

offerOwn("todo", ({ run: { root } }) => ({
  list: async () => {
    const files = (await allFiles(root, false)).filter(({ size }) => size < 1_000_000);
    const found = await Promise.all(files.map(async ({ path }) =>
      scanTodos(path, await readFile(path).catch(() => "")).map(({ line, word, who, text }) => ({ path: shortOf(root, path), line, word, who, text }))
    ));
    return found.flat();
  },
}));

offerOwn("stats", ({ run: { root } }) => ({
  count: async () => byFormat(await invoke<FileStat[]>("stats_files", { root })).map(({ format, files, lines, size }) => ({ language: format, files, lines, size })),
}));

offerOwn("usage", ({ run }) => {
  let from: unknown, now: UsageNow | undefined;
  return {
    now: stateOf(() => {
      const { machine, samples } = usageNow() ?? {}, last = samples?.at(-1);
      // The same object until there is a new sample, or a component would draw for ever.
      if (last === from) return now;
      from = last;
      now = last && machine && { cpu: last.cpu.all, gpu: last.gpus.find((it) => it)?.all, memory: last.memory.all, memoryTotal: machine.memory, disk: last.disk.all };
      return now;
    }, (changed) => owned(run, onUsage(changed))),
  };
});

offerOwn("preview", ({ run, need }) => {
  const { root } = run;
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
});

const textOf = (body: Outgoing["body"]) => body.map((part) => ("text" in part ? part.text : "")).join("");
const answerOf = ({ entry, body }: Result): HttpAnswer => {
  if (!entry.response) throw problem("failed", entry.error ?? "There was no answer");
  return { url: entry.response.url, status: entry.response.status, headers: entry.response.headers, body, time: entry.took };
};
offerOwn("http", ({ run }) => {
  const { root } = run;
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
      const path = fullOf(root, it.path);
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
      return owned(run, () => void waysOut.all.delete(way));
    },
  };
});

offerOwn("docker", ({ run: { root } }) => {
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
});

offerOwn("s3", ({ run: { root } }) => {
  const connection = async (id: string) => {
    const it = (await plainly(s3.connections(root))).find((it) => it.id === id || it.name === id);
    if (!it) throw problem("not-found", `There is no connection “${id}”`);
    return it;
  };
  /** The same limits as in the panel: read only is read only, and production is asked for. */
  const change = async (id: string, what: string) => {
    const it = await connection(id);
    if (it.readOnly) throw problem("not-allowed", `${it.name} is read only`);
    if (it.stage === "production" && !(await ask(what, { title: `Change ${it.name}?`, kind: "warning", okLabel: "Change" }))) throw problem("cancelled", "Nothing was changed");
    return it.id;
  };
  const at = ({ bucket, key }: S3Place, id: string) => ({ id, bucket, prefix: key });
  return {
    connections: async () => (await plainly(s3.connections(root))).map(({ id, name, stage, readOnly }) => ({ id, name, stage, readOnly })),
    buckets: async (id) => (await plainly(s3.buckets((await connection(id)).id))).map(({ name }) => name),
    list: async (place, next) => {
      const { folders, files, next: more } = await plainly(s3.list(at(place, (await connection(place.connection)).id), false, next));
      return { folders, files: files.map(({ key, size, modified }) => ({ key, size, modified })), next: more };
    },
    readText: async ({ connection: id, bucket, key }) => {
      const found = await plainly(s3.preview((await connection(id)).id, bucket, key));
      if (found.kind !== "text") throw problem("failed", `${key} is no text, or it is too long`);
      return found.text;
    },
    write: async ({ connection: id, bucket, key }, text) => plainly(s3.write(await change(id, `Write ${key} in ${bucket}`), bucket, key, text)),
    remove: async ({ connection: id, bucket, key }) => plainly(s3.removeKeys(await change(id, `Delete ${key} in ${bucket}`), bucket, [key])),
    share: async ({ connection: id, bucket, key }, seconds) => (await plainly(s3.share((await connection(id)).id, bucket, key, seconds, false, false))).url,
  };
});

offerOwn("database", ({ run: { root } }) => {
  const connection = async (id: string) => {
    const it = (await plainly(dbConnections(root))).find((it) => it.id === id || it.name === id);
    if (!it) throw problem("not-found", `There is no connection “${id}”`);
    // With the passwords that it keeps. Without them, the panel asks.
    if (!(await dbOpened()).includes(it.id)) await plainly(dbOpen(root, it.id, {}, []));
    return it;
  };
  return {
    connections: async () => (await plainly(dbConnections(root))).map(({ id, name, kind, database }) => ({ id, name, kind, database })),
    query: async (id, text) => {
      const it = await connection(id);
      const key = `plugin-${crypto.randomUUID()}`;
      const go = (write: boolean) => dbQuery(it.id, key, it.database, text, null, write);
      const { columns, rows, affected, more } = await plainly(go(false).catch(async (error) => {
        if (failure(error).kind !== "writes") throw error;
        if (!(await ask(text, { title: `Change ${it.name}?`, kind: "warning", okLabel: "Run" }))) throw problem("cancelled", "Nothing was changed");
        return go(true);
      }));
      return { columns: columns.map(({ name }) => name), rows: rows.map((row) => row.map((cell) => (cell === null || typeof cell === "string" ? cell : cell.text))), changed: affected ?? undefined, more };
    },
    openTable: async (id, table, schema) => {
      const it = await connection(id);
      openTable(dockOf(root), it, schema ?? it.database, table);
    },
    openQuery: async (id, text = "") => {
      const it = await connection(id);
      await plainly(addQuery(dockOf(root), it.id, it.database, text));
    },
  };
});

offerOwn("issues", ({ run: { root } }) => {
  const all = async () => {
    const found = await plainly(issuesRead(root));
    if (found.state !== "ready") throw problem("not-found", "The repository has no issues branch");
    return found;
  };
  const issueOf = ({ id, fields, body, path }: ReturnType<typeof parseIssue>): Issue => ({
    id, title: fields.summary ?? "", status: fields.status ?? "open", open: !CLOSED.includes(fields.status), fields, body, path,
  });
  return {
    list: async () => (await all()).files.map(parseIssue).map(issueOf),
    create: async ({ title, fields = {}, body = {} }) => {
      const template = parseTemplate((await all()).template);
      const values = Object.fromEntries(template.fields.map(({ name, value, choices }) => [name, choices.length ? choices[0] : value]));
      const { path, key } = await plainly(issuesCreate(root, write(template, { ...values, status: "open", ...fields, summary: title }, body)));
      return /(?:^|\/)(\d+)[^/]*$/.exec(path ?? "")?.[1] ?? key;
    },
    setField: async (id, name, value) => {
      const it = (await all()).files.find((file) => parseIssue(file).id === id);
      if (!it) throw problem("not-found", `There is no issue ${id}`);
      await plainly(issuesUpdate(root, it.path, it.text, setField(it.text, name, value)));
    },
    open: async () => showIssues(dockOf(root)),
  };
});

offerOwn("github", ({ run: { root }, need }) => ({
  user: async () => (await githubStatus()).login ?? undefined,
  repository: async () => githubRepo((await overview(root))?.origin) || undefined,
  request: async (method, path, body) => {
    need("github", method.toUpperCase() === "GET" ? "read" : "write");
    const text = await plainly(invoke<string>("plugin_github", { method, path, body: body === undefined ? null : JSON.stringify(body) }));
    return (text ? JSON.parse(text) : undefined) as never;
  },
}));

offerOwn("workflows", ({ run: { root } }) => ({
  list: async () => {
    const runs = latestRuns(projectRuns(root));
    const files = (await allFiles(root, false)).map(({ path }) => path).filter((path) => isWorkflow(root, path)).map((path) => shortOf(root, path));
    return files.map((path) => ({ path, state: [...runs].find((run) => run.path === path)?.status }));
  },
  run: async (path) => runWorkflow(dockOf(root), root, fullOf(root, path)),
}));
