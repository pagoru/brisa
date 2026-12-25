import * as api from "../../../git/api";
import { changed } from "../../../git/repo";
import { settleEditors } from "../../../temp";
import type { Commit, Git, GitStatus } from "../../api/brisa";
import { runGit } from "../core";
import { asked, problem } from "../errors";
import { through } from "../hooks";
import { owned, reportError } from "../registry";
import { isRevision } from "../may";
import type { Context } from "./context";

/** Splits what `git log` gives: a character that no message has. */
const FIELD = "\u001f", RECORD = "\u001e";
const FORMAT = ["%H", "%s", "%B", "%an", "%ae", "%at", "%P", "%D"].join("%x1f") + "%x1e";

function commits(text: string): Commit[] {
  return text.split(RECORD).map((it) => it.trimStart()).filter(Boolean).map((it) => {
    const [id, subject, message, author, email, time, parents, refs] = it.split(FIELD);
    return { id, subject, message: message.trim(), author, email, time: Number(time) * 1000, parents: parents.split(" ").filter(Boolean), refs: refs.trim().split(", ").filter(Boolean) };
  });
}

export function createGit({ run, need }: Context): Git {
  const { root } = run;
  const git = (...args: string[]) => asked(runGit(root, args));
  const read = () => need("git", "read");
  const revision = (text: string) => {
    if (!isRevision(text)) throw problem("failed", `“${text}” is no branch or commit`);
    return text;
  };
  /** Changes the repository, after what the editors hold is on the disk. */
  const change = async <T,>(work: () => Promise<T>): Promise<T> => {
    need("git", "write");
    await settleEditors(root);
    try {
      return await asked(work());
    } finally {
      changed(root);
    }
  };
  const status = async (): Promise<GitStatus> => {
    read();
    const it = await api.overview(root);
    if (!it) throw problem("not-found", "This project does not use Git");
    return {
      branch: it.branch, commit: it.head, upstream: it.upstream ?? undefined, ahead: it.ahead, behind: it.behind, doing: it.operation ?? undefined,
      changes: it.changes.map(({ path, kind, staged }) => ({ path, kind, staged })),
    };
  };
  const stopped = (outcome: api.Outcome) => {
    if (outcome.stopped) throw problem("failed", outcome.note ?? "There are conflicts to solve");
  };

  return {
    status,
    diff: (path, { from, to } = {}) => (read(), git("diff", ...(from ? [from, ...(to ? [to] : [])].map(revision) : ["HEAD"]), "--", path)),
    show: (path, commit = "HEAD") => (read(), git("show", `${revision(commit)}:./${path}`)),
    log: async ({ limit = 100, path, from } = {}) => (read(), commits(await git("log", `--format=${FORMAT}`, `--max-count=${Number(limit)}`, ...(from ? [revision(from)] : []), ...(path ? ["--", path] : [])))),
    blame: async (path) => {
      read();
      const text = await git("blame", "--porcelain", "--", path);
      const known = new Map<string, Commit>(), lines: { line: number; commit: Commit }[] = [];
      let now: Commit | undefined;
      for (const row of text.split("\n")) {
        const head = /^([0-9a-f]{40,64}) \d+ (\d+)/.exec(row);
        if (head) {
          now = known.get(head[1]) ?? { id: head[1], subject: "", message: "", author: "", email: "", time: 0, parents: [], refs: [] };
          known.set(head[1], now);
          lines.push({ line: +head[2], commit: now });
        } else if (now && !row.startsWith("\t")) {
          const [key, value] = [row.slice(0, row.indexOf(" ")), row.slice(row.indexOf(" ") + 1)];
          if (key === "author") now.author = value;
          else if (key === "author-mail") now.email = value.replace(/[<>]/g, "");
          else if (key === "author-time") now.time = Number(value) * 1000;
          else if (key === "summary") now.subject = now.message = value;
        }
      }
      return lines;
    },
    branches: async () => (read(), (await asked(api.refs(root))).map((it) => ({ name: it.name, remote: it.remote ?? undefined, current: it.current, upstream: it.upstream || undefined }))),
    stage: (paths, on = true) => change(async () => {
      for (const path of paths) await api.stage(root, path, on);
    }),
    commit: (commit) => {
      need("git", "write");
      return through(root, "git.commit", ({ message, paths, amend = false }) => change(async () => {
        await api.commit(root, paths, [], message, amend);
        return (await git("rev-parse", "HEAD")).trim();
      }), commit);
    },
    checkout: (branch, { create = false } = {}) => {
      need("git", "write");
      return through(root, "git.checkout", (name) => change(async () => {
        if (create) return api.createBranch(root, name, "HEAD", true);
        const note = await api.checkout(root, null, name, "keep");
        if (note) throw problem("failed", note);
      }), branch);
    },
    fetch: () => change(() => api.fetch(root)),
    pull: () => change(async () => stopped(await api.pull(root, false))),
    push: (options = {}) => {
      need("git", "write");
      return through(root, "git.push", ({ branch, force = false }) => change(async () => {
        const plan = await api.pushPlan(root);
        await api.push(root, plan.remote, branch ?? plan.branch, force);
      }), options);
    },
    merge: (branch) => change(async () => stopped(await api.merge(root, branch))),
    stash: (action) => change(() => api.stash(root, action === "pop")),
    run: (...args) => {
      // Git runs the programs that its options and settings name.
      need("run", "git");
      return change(() => runGit(root, args));
    },
    onChange: (heard) => {
      read();
      let last = "";
      const look = () => status().then((now) => {
        const text = JSON.stringify(now), first = !last;
        if (text === last) return;
        last = text;
        if (!first) heard(now);
      }).catch((error) => reportError(run, error));
      const listen = (e: Event) => (e as CustomEvent).detail === root && void look();
      void look();
      window.addEventListener("brisa:fs", listen);
      return owned(run, () => window.removeEventListener("brisa:fs", listen));
    },
  };
}
