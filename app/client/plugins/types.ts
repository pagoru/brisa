/**
 * The types that the plugins folder needs, so that the editor knows `brisa` and React there. They are written
 * into `node_modules`, where TypeScript looks for them and Brisa skips them.
 */
import { fileInfo, writePlugins } from "./host/core";
import { pluginsFolder } from "./host/host";

/** The packages that Brisa gives to plugins without their types: the names are known, and what they have is not checked. */
const LOOSE = ["react-dom", "style-mod", "@codemirror/language-data", "*?raw", "*.css"];
/** Those with their types, by the file that a package begins with. Other files keep their place beside it. */
const BEGINS = /^((?:@[\w-]+\/)?[\w-]+)\/(dist\/index|dist\/cjs\/index|dist-js\/index|lib\/esm\/main|typings\/[\w-]+)\.d\.ts$/;
const TYPED = import.meta.glob<string>([
  "../../../node_modules/@codemirror/{autocomplete,commands,lang-javascript,lang-json,lang-sql,language,lint,merge,search,state,view}/dist/index.d.ts",
  "../../../node_modules/@lezer/{common,highlight,lr}/dist/index.d.ts",
  "../../../node_modules/codemirror/dist/index.d.ts",
  "../../../node_modules/{dockview,dockview-core,dockview-react}/dist/cjs/**/*.d.ts",
  "../../../node_modules/@tauri-apps/{api/*,plugin-{clipboard-manager,dialog}/dist-js/index}.d.ts",
  "../../../node_modules/jsonc-parser/lib/esm/main.d.ts",
  "../../../node_modules/@xterm/{addon-fit,xterm}/typings/*.d.ts",
], { query: "?raw", import: "default" });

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
  const { default: parts } = await import("./api/parts.json");
  const typed = await Promise.all(Object.entries(TYPED).map(async ([path, read]) => [path.slice(path.indexOf("node_modules/") + 13), await read()]));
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
    // What a copy of a panel of Brisa imports. The two folders are side by side, as in Brisa.
    ...Object.fromEntries(Object.entries(parts).map(([path, text]) => [`node_modules/@brisa/${path}`, text])),
    "node_modules/@brisa/parts/plugins/api/brisa.d.ts": 'export * from "@brisa/api";\n',
    ...Object.fromEntries(typed.flatMap(([path, text]) => {
      const [, name, begin] = BEGINS.exec(path) ?? [];
      return [[`node_modules/${path}`, text], ...(name ? [[`node_modules/${name}/package.json`, own(name, `${begin}.d.ts`)]] : [])];
    })),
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
