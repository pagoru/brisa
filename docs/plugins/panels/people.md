# Issues, GitHub and Workflows

```ts api
export interface PluginApis { issues: Issues; github: GitHub; workflows: Workflows }
/** Those on the `issues` branch of the repository. For those on GitHub, use `github.request`. */
export type Issues = {
  list(): Promise<Issue[]>;
  /** Gives its id. `body` has the text of each section of the template, by its title. */
  create(issue: { title: string; fields?: Record<string, string>; body?: Record<string, string> }): Promise<string>;
  setField(id: string, name: string, value: string): Promise<void>;
  open(): Promise<void>;
};
export type Issue = { id: string; title: string; status: string; open: boolean; fields: Record<string, string>; body: string; path: string };
export type GitHub = {
  /** The name of the account, or undefined without one. */
  user(): Promise<string | undefined>;
  /** Such as "pagoru/brisa", when the project is on GitHub. */
  repository(): Promise<string | undefined>;
  /** GitHub's REST API, with the account of the person. */
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
};
export type Workflows = {
  /** The workflow files, with how the last run here went. */
  list(): Promise<{ path: string; state?: "running" | "pass" | "fail" | "skipped" }[]>;
  run(path: string): Promise<void>;
};
```

`github.request` needs the permission `"github": "read"`, or `"write"` for anything but GET. The token itself is never given.

## Example: who starred it

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  const github = brisa.plugins.use("github");
  brisa.commands.add({
    id: "stars",
    title: "Count Stars",
    run: async () => {
      const { stargazers_count } = await github.request<{ stargazers_count: number }>("GET", `/repos/${await github.repository()}`);
      brisa.dialogs.toast(`${stargazers_count} stars`);
    },
  });
});
```
