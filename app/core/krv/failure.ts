import type { Any } from "./shape.ts";

/** An error whose `failure` is what the panel shows. */
export class Failure extends Error {
  constructor(readonly value: Any) { super(value.message ?? value.kind); }
}
export const wrong = (message: string): never => { throw new Failure({ kind: "message", message }); };

/** What failed, as the panel shows it. deno-krv explains itself; where in its code does not matter. */
export const failureOf = (e: Any): Any => e instanceof Failure ? e.value : { kind: "message", message: e instanceof Error ? e.message.replace(/\n\s+at [^]*$/, "").replaceAll(/file:\/\/\S*\/|data:\S+/g, "") : String(e) };
