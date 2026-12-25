# Terminals, tasks and programs

They need the permission `run`: see [permissions.md](../permissions.md).

```ts api
export interface Brisa { readonly process: Process; readonly terminal: Terminals; readonly tasks: Tasks }
export type Process = {
  /** Waits for the end. Fails only when it cannot start. */
  run(program: string, args?: string[], options?: RunOptions): Promise<Output>;
  /** Talks with it while it runs. It ends with the plugin. */
  start(program: string, args?: string[], options?: RunOptions): Promise<Child>;
  /** Where a program is, in the toolchain of the project. */
  find(program: string): Promise<string | undefined>;
};
export type RunOptions = { cwd?: string; env?: Record<string, string>; input?: string; timeout?: number };
export type Output = { code: number; out: string; error: string };
export type Child = {
  write(text: string): Promise<void>;
  onOut(run: (text: string) => void): Off;
  onError(run: (text: string) => void): Off;
  readonly ended: Promise<number>;
  stop(): void;
};
/** From the plugin `terminal`. */
export type Terminals = {
  open(options?: TerminalOptions): Promise<TerminalRef>;
  all(): TerminalRef[];
  onOpen(run: (terminal: TerminalRef) => void): Off;
  /** Makes links of what matches in the output. */
  link(pattern: RegExp, open: (match: RegExpMatchArray) => void): Off;
};
export type TerminalOptions = { title?: string; command?: string; cwd?: string; env?: Record<string, string>; focus?: boolean };
export type TerminalRef = {
  readonly id: string;
  readonly title: string;
  write(text: string): void;
  onOut(run: (text: string) => void): Off;
  readonly ended: Promise<number>;
  close(): void;
};
/** From the plugin `tasks`. */
export type Tasks = {
  list(): Promise<Task[]>;
  run(task: Task): Promise<Run>;
  running(): Run[];
  /** Finds tasks somewhere else, such as a Makefile. */
  provide(source: { name: string; files: string[]; tasks: (path: string, text: string) => Task[] }): Off;
  onChange(run: (running: Run[]) => void): Off;
};
export type Task = { name: string; command: string; cwd: string; about?: string };
export type Run = { task: Task; readonly state: "running" | "done" | "failed" | "stopped"; readonly ended: Promise<number>; stop(): void; again(): void };
```

```rust api
impl Brisa {
    pub fn process(&self) -> Process;
    pub fn terminal(&self) -> Terminals;
    pub fn tasks(&self) -> Tasks;
}
impl Process {
    pub fn run(&self, program: &str, args: &[&str], options: RunOptions) -> Result<Output>;
    pub fn start(&self, program: &str, args: &[&str], options: RunOptions) -> Result<Child>;
    pub fn find(&self, program: &str) -> Option<String>;
}
pub struct RunOptions { pub cwd: Option<String>, pub env: Vec<(String, String)>, pub input: Option<String>, pub timeout: Option<u64> }
pub struct Output { pub code: i32, pub out: String, pub error: String }
impl Child {
    pub fn write(&self, text: &str) -> Result<()>;
    pub fn on_out(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off;
    pub fn on_end(&self, run: impl Fn(i32) -> Result<()> + 'static) -> Off;
    pub fn stop(&self);
}
impl Terminals {
    pub fn open(&self, title: &str, command: Option<&str>) -> Result<TerminalRef>;
    pub fn all(&self) -> Vec<TerminalRef>;
}
impl TerminalRef {
    pub fn id(&self) -> String;
    pub fn write(&self, text: &str);
    pub fn on_out(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off;
    pub fn close(&self);
}
impl Tasks {
    pub fn list(&self) -> Result<Vec<Task>>;
    pub fn run(&self, task: &Task) -> Result<()>;
    pub fn provide(&self, name: &str, files: &[&str], tasks: impl Fn(&str, &str) -> Vec<Task> + 'static) -> Off;
}
pub struct Task { pub name: String, pub command: String, pub cwd: String, pub about: Option<String> }
```
