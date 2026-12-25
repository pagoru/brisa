# Permissions

`permissions` in `plugin.json` says what a plugin needs. People see it in plain words before they install, and again when an update asks for more.

| Key | Values | People read |
| --- | --- | --- |
| `files` | `"read"`, `"write"` | Read (and change) the files of the project |
| `files` | `"anywhere"` | Read and change any file of this computer |
| `run` | `["deno", "docker"]`, `"any"` | Run these programs |
| `net` | `["api.github.com", "*.example.com"]`, `"any"` | Connect to these addresses |
| `git` | `"read"`, `"write"` | See, or change, the Git repository |
| `github` | `"read"`, `"write"` | Use your GitHub account |
| `preview` | `"control"` | Control the page in Web Preview |
| `clipboard` | `true` | Read the clipboard |
| `secrets` | `true` | Keep passwords in your keychain |
| `settings` | `"write"` | Change settings of Brisa and other plugins |
| `projects` | `true` | See and open other projects |

Without one, the call fails with `not-allowed`. Programs and addresses can also be asked for while it runs: `brisa.permissions.ask`.

```ts api
export interface Brisa { readonly permissions: Permissions }
export type Permissions = {
  has(name: string, value?: string): boolean;
  /** Asks people: once, always in this project, or no. */
  ask(name: string, value: string, why: string): Promise<boolean>;
};
```

```rust api
impl Brisa { pub fn permissions(&self) -> Permissions; }
impl Permissions {
    pub fn has(&self, name: &str, value: Option<&str>) -> bool;
    pub fn ask(&self, name: &str, value: &str, why: &str) -> Result<bool>;
}
```

## What needs which

- **Files**, also the text of open editors: `files`. What the plugin keeps in `data:/` is always its own. A link counts for where it leads. In `.git`, reading needs `git` too, and writing is `"anywhere"`, as what is there can run programs.
- **Command lines**, of terminals and tasks: `run` for their first word. One with `;`, `|`, `$` and the like can run more, so it needs `"any"`. So do typing in a terminal, the output of one that the plugin did not open, and the settings that name programs.
- **`git.run`**: `"git": "write"`, and `git` in `run`.
- **Formatters**: `"files": "write"`.
- **Commands of other plugins**: their id in `requires` or `optional`.

What people answer to `ask` is kept by Brisa, out of reach of the plugin, whose styles are off while a question shows.

## What this protects, and what it does not

- **Rust** is closed in. A WebAssembly plugin has no way to the disk, the network or programs apart from the API, so its permissions are a wall. A plugin with both halves is as open as its TypeScript.
- **TypeScript** is not. It runs in the same window as Brisa, which is what lets it change everything. A plugin written to do harm could go around the API. Its permissions tell what an honest plugin does, and catch mistakes.
- **Building is not.** Brisa builds the Rust of your own plugins with cargo, which runs what your crates bring. What you install comes built.
- **A program is not either.** `run` starts it with everything your user can do.

So what protects people from bad TypeScript is the [review](publish.md) of its source in the official repository, where it is also built. A plugin from any other address comes with a warning. Naming a panel in `requires` or `optional` can bring more, such as the databases of Database: people read that too.

In a project that is not [trusted](../trust.md) no plugin can run a program.
