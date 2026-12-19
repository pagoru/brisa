import { Project, type Scope } from "./scopes.ts";

const scope = {
  kind: "deno", dir: "/p/app", importBase: "/p/app", files: [], compilerOptions: {},
  imports: { "system/": "./src/system/", "@shared/": "../shared/src/", "@shared/deep/": "../shared/src/deep/", "@std/cli": "jsr:@std/cli@^1", main: "./src/main.ts" },
} as Scope;
const alias = (target: string) => Project.prototype.aliasFor.call(null, scope, target);
const equal = (a: unknown, b: unknown) => {
  if (a !== b) throw new Error(`${a} is not ${b}`);
};

Deno.test("a file under a mapped folder is imported by its alias", () => {
  equal(alias("/p/shared/src/utils/response.utils.ts"), "@shared/utils/response.utils.ts");
  equal(alias("/p/shared/src/deep/a.ts"), "@shared/deep/a.ts");
  equal(alias("/p/app/src/system/x/y.ts"), "system/x/y.ts");
  equal(alias("/p/app/src/main.ts"), "main");
  equal(alias("/p/app/src/other/z.ts"), undefined);
});
