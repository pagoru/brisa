import { realPaths } from "../core";
import { problem } from "../errors";
import { allows } from "../manifest";
import { isWhole, missingFor, plainPath, plainWhole, whereIs, type Where } from "../may";
import type { Context } from "./context";

/** The whole path of what a plugin names, once it may read or write there. A link counts for where it leads. */
export function createPaths({ run, need }: Context, own: string) {
  const { root, permissions } = run;
  const check = (where: Where, mode: "read" | "write") => {
    const missing = missingFor(permissions, where, mode);
    if (missing) need(...missing);
  };
  return async (path: string, mode: "read" | "write"): Promise<string> => {
    let whole: string;
    if (path.startsWith("data:/")) {
      const inside = plainPath(path.slice("data:/".length));
      if (inside === undefined) throw problem("not-allowed", `${path} is outside the data of the plugin`);
      whole = inside ? `${own}/${inside}` : own;
    } else if (isWhole(path)) whole = plainWhole(path);
    else {
      const inside = plainPath(path);
      if (inside === undefined) {
        need("files", "anywhere");
        throw problem("not-found", `${path} is outside the project: use the whole path`);
      }
      whole = inside ? `${root}/${inside}` : root;
    }
    check(whereIs(whole, { root, own }), mode);
    if (!allows(permissions, "files", "anywhere")) {
      const [real, realRoot, realOwn] = await realPaths([whole, root, own]);
      check(real === null ? "outside" : whereIs(real, { root: realRoot ?? root, own: realOwn ?? own }), mode);
    }
    return whole;
  };
}
