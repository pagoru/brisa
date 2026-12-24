# Project, Changes, Log, TODO, Statistics and System Usage

Files, commits and branches: [files](../api/files.md) and [git](../api/git.md).

```ts api
export interface PluginApis { project: ProjectPanel; changes: Changes; log: Log; todo: Todo; stats: Stats; usage: Usage }
export type ProjectPanel = {
  /** The folder that the panel and the searches are limited to. Undefined for the whole project. */
  readonly folder: State<string | undefined>;
};
export type Changes = {
  /** The commit message being written. */
  readonly message: State<string>;
  open(): Promise<void>;
};
export type Log = {
  open(): Promise<void>;
  /** The commits that changed a file. */
  history(path: string): Promise<void>;
};
export type Todo = {
  /** TODO and FIXME comments of the whole project. */
  list(): Promise<{ path: string; line: number; word: string; who: string; text: string }[]>;
};
export type Stats = {
  count(): Promise<{ language: string; files: number; lines: number; size: number }[]>;
};
export type Usage = {
  /** The computer is measured only while someone listens. */
  readonly now: State<UsageNow | undefined>;
};
/** `cpu` and `gpu` in percent, `memory` in bytes, `disk` in bytes a second. */
export type UsageNow = { cpu: number; gpu?: number; memory: number; memoryTotal: number; disk: number };
```

## Example: Commit Types

Buttons above the commit message.

```tsx
import { plugin, Segmented, useValue } from "@brisa/api";

const types = ["feat", "fix", "docs", "refactor", "test", "chore"];

export default plugin((brisa) => {
  const { message } = brisa.plugins.use("changes");

  const Types = () => {
    const text = useValue(message);
    const type = types.find((it) => text.startsWith(`${it}: `));
    const rest = type ? text.slice(type.length + 2) : text;
    return <Segmented value={type} options={types} onChange={(next) => message.set(next === type ? rest : `${next}: ${rest}`)} />;
  };

  // The place above the commit message of the Changes panel.
  brisa.slots.add("changes.message.before", () => <Types />);
});
```
