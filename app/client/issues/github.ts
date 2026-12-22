/** The issues of a GitHub repository, read and changed through the user's `gh`. */
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "../invoke";
import { repoKey } from "../sync/projects";
import { whenQuiet } from "../typing";

export type Label = { name: string; color: string };
export type GithubIssue = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  /** Closed ones only. */
  reason: "completed" | "not_planned" | null;
  author: string;
  assignees: string[];
  labels: Label[];
  comments: number;
  created: string;
  url: string;
};
export type Comment = { author: string; created: string; body: string };
export type GithubAnswer = {
  /** `off`: the repository has its issues turned off. */
  state: "ready" | "signin" | "off";
  issues: GithubIssue[];
  labels: Label[];
  /** There are older ones than `limit`. */
  more: boolean;
  /** Its default branch. Empty without one. */
  main: string;
};
type Text = Pick<GithubIssue, "title" | "body">;
/** `before` is the text the edit was made on: it is refused when someone changed it meanwhile. */
export type Edit = { text?: Text; before?: Text; state?: GithubIssue["state"]; reason?: GithubIssue["reason"]; addLabel?: string; removeLabel?: string };

/** `owner/name` of a GitHub address; empty for another host. */
export const githubRepo = (origin?: string | null) => {
  const [host, ...path] = (repoKey(origin ?? "") ?? "").split("/");
  return host === "github.com" ? path.join("/") : "";
};

export const createIssue = (repo: string, title: string, body: string, labels: string[]) => invoke<number>("github_issue_create", { repo, title, body, labels });
export const editIssue = (repo: string, number: number, edit: Edit) => invoke<void>("github_issue_edit", { repo, number, edit });
export const comments = (repo: string, number: number) => invoke<Comment[]>("github_issue_comments", { repo, number });
export const comment = (repo: string, number: number, body: string) => invoke<void>("github_issue_comment", { repo, number, body });

/** Without a `name`, GitHub gives the branch its own. Resolves to its name, once `origin` has it. */
export const issueBranch = (root: string, repo: string, number: number, name: string | null, base: string) => invoke<string>("github_issue_branch", { root, repo, number, name, base });

export function matchesGithub(issue: GithubIssue, query: string) {
  const text = [`#${issue.number}`, issue.title, issue.body, issue.author, issue.state, ...issue.assignees, ...issue.labels.map((l) => l.name)].join("\n").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

const EVERY_MS = 5 * 60_000;
const cache = new Map<string, GithubAnswer>();

/** Kept per repository, so the list is there at once. Asked for when it shows, when the window comes back and every 5 minutes, not on file changes. */
export function useGithubIssues(repo: string, active: boolean, limit: number) {
  const [data, setData] = useState(() => cache.get(repo));
  const [error, setError] = useState("");
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const found = await invoke<GithubAnswer>("github_issues", { repo, limit });
      if (mine !== turn.current) return;
      cache.set(repo, found);
      setData(found);
      setError("");
    } catch (e) {
      if (mine === turn.current) setError(String(e));
    }
  }, [repo, limit]);
  useEffect(() => {
    if (!active) return;
    const quiet = () => whenQuiet(`issues:${repo}`, () => void load());
    void load();
    const timer = setInterval(quiet, EVERY_MS);
    window.addEventListener("focus", quiet);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", quiet);
    };
  }, [active, load]);
  return { data, error, load };
}
