/**
 * The types that the plugins folder needs, so that the editor knows `brisa` and React there. They are written
 * into `node_modules`, where TypeScript looks for them and Brisa skips them.
 */
import { fileInfo, writePlugins } from "./host/core";
import { pluginsFolder } from "./host/host";

/** The packages that Brisa gives to plugins without their types: the names are known, and what they have is not checked. */
const LOOSE = ["autocomplete", "commands", "language", "lint", "search", "state", "view"].map((name) => `@codemirror/${name}`).concat("@lezer/common", "@lezer/highlight", "@lezer/lr", "dockview-react", "react-dom");

/** React asks for the types of every CSS property, which are 900 KB. */
const CSS = `export interface Properties<Length = string | number, Time = string> {
  [name: string]: Length | Time | number | undefined;
}
`;
const CONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["react", "brisa-packages"]
  }
}
`;
const own = (name: string, types = "index.d.ts") => `${JSON.stringify({ name, version: "1.0.0", types })}\n`;

let written: Promise<void> | undefined;
/** Writes them once in a window. What is the same already stays as it is. */
export const writeTypes = () => (written ??= write().catch((error) => {
  written = undefined;
  throw error;
}));

async function write() {
  const [api, index, global, jsx, about] = (await Promise.all([
    import("./api/brisa.d.ts?raw"),
    import("../../../node_modules/@types/react/index.d.ts?raw"),
    import("../../../node_modules/@types/react/global.d.ts?raw"),
    import("../../../node_modules/@types/react/jsx-runtime.d.ts?raw"),
    import("../../../node_modules/@types/react/package.json?raw"),
  ])).map((it) => it.default);
  // The user may have changed it.
  const config = !(await fileInfo(`${pluginsFolder()}/tsconfig.json`)) && { "tsconfig.json": CONFIG };
  await writePlugins({
    ...config,
    "node_modules/@brisa/api/package.json": own("@brisa/api"),
    "node_modules/@brisa/api/index.d.ts": api,
    "node_modules/@types/react/package.json": about,
    "node_modules/@types/react/index.d.ts": index,
    "node_modules/@types/react/global.d.ts": global,
    "node_modules/@types/react/jsx-runtime.d.ts": jsx,
    "node_modules/csstype/package.json": own("csstype"),
    "node_modules/csstype/index.d.ts": CSS,
    "node_modules/@types/brisa-packages/package.json": own("@types/brisa-packages"),
    "node_modules/@types/brisa-packages/index.d.ts": LOOSE.map((name) => `declare module "${name}";\n`).join(""),
  });
}
