/** What the project gets for `@da/deno-krv`: the same library, but Brisa decides what `openKRV` opens. */
import * as real from "brisa:deno-krv";
export * from "brisa:deno-krv";

// deno-lint-ignore no-explicit-any
type Any = any;
export type Hooks = { defined?: (config: Any) => void; open?: (options: Any) => Promise<unknown> };
export const hooks = ((globalThis as Any).__brisaKrv ??= {}) as Hooks;

export const defineKRV = (config: Any) => {
  hooks.defined?.(config);
  return real.defineKRV(config);
};
export const openKRV = (options: Any) => (hooks.open ? hooks.open(options) : real.openKRV(options));
