/** On Linux nothing is drawn before the settings give the corners their radius (docs/window-corners.md). */
import { match } from "node:assert";

const read = (file: string) => Deno.readTextFileSync(new URL(file, import.meta.url));

Deno.test("the window stays empty until the settings are in, also when they fail to load", () => {
  match(read("app.css"), /html\.round:not\(\.ready\) body \{\s*visibility: hidden;/);
  match(read("main.tsx"), /loadSettings\(\)[^;]*\.catch\(console\.error\)[^;]*\.then\(\(\) => document\.documentElement\.classList\.add\("ready"\)\)/);
});
