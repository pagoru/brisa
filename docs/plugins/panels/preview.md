# Web Preview

```ts api
export interface PluginApis { preview: Preview }
export type Preview = {
  /** An address, or a path of the dev server such as "/about". */
  open(address: string): Promise<void>;
  /** The dev servers found in the project. */
  readonly servers: State<string[]>;
  /** Whether it shows a page now, which everything below needs. */
  readonly ready: State<boolean>;
  page(): Promise<PreviewPage>;
  reload(): Promise<void>;
  /** Runs in the page, and gives what JSON can hold. */
  evaluate<T>(code: string): Promise<T>;
  /** A PNG of what shows. */
  screenshot(): Promise<Uint8Array>;
  /** Click, type and wait, as in a test. All of them wait for the element first. */
  click(selector: string): Promise<void>;
  type(selector: string, text: string): Promise<void>;
  waitFor(selector: string, seconds?: number): Promise<void>;
  /** Straight to Chrome's own protocol, for anything else. */
  chrome<T>(method: string, input?: object): Promise<T>;
};
export type PreviewPage = { url: string; title: string };
```

Everything from `page` on needs the permission `"preview": "control"`, because the page can be one where people are signed in. With several screens it is the one that was opened last. A preview in a window of its own is out of reach.

## Example: screenshots with a command

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.commands.add({
    id: "shot",
    title: "Save Screenshot of Page",
    run: async () => {
      await brisa.files.write("page.png", await brisa.plugins.use("preview").screenshot());
      brisa.dialogs.toast("Saved page.png", { tone: "good" });
    },
  });
});
```
