/** The worker of a database, or of a call, as the rest of the service sees it. */
import type { Any } from "./shape.ts";
import { Failure } from "./failure.ts";

/** It was closed while it worked. */
export class Closed extends Failure {
  constructor() { super({ kind: "message", message: "It was stopped." }); }
}

export class Host {
  #worker: Worker;
  #waiting = new Map<number, { resolve: (v: Any) => void; reject: (e: unknown) => void }>();
  #id = 0;
  closed = false;
  #leaving = false;
  constructor(code = new URL("./engine.ts", import.meta.url)) {
    this.#worker = new Worker(code, { type: "module" });
    this.#worker.onmessage = ({ data }) => {
      const it = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if (data.error) it?.reject(new Failure(data.error));
      else it?.resolve(data.value);
      if (this.#leaving) this.leave();
    };
    this.#worker.onerror = (e) => {
      e.preventDefault();
      this.close(new Failure({ kind: "message", message: e.message.replace(/^Uncaught (\(in promise\) )?/, "") }));
    };
  }
  call(method: string, args: Any = {}): Promise<Any> {
    if (this.closed) return Promise.reject(new Closed());
    return new Promise((resolve, reject) => {
      const id = ++this.#id;
      this.#waiting.set(id, { resolve, reject });
      this.#worker.postMessage({ id, method, args });
    });
  }
  /** Closes once it has answered what it was asked, also by whoever just got hold of it. */
  leave() {
    this.#leaving = true;
    setTimeout(() => this.#waiting.size || this.close());
  }
  close(why: unknown = new Closed()) {
    if (this.closed) return;
    this.closed = true;
    this.#worker.terminate();
    for (const { reject } of this.#waiting.values()) reject(why);
    this.#waiting.clear();
  }
}

/** Does one thing in a worker of its own, which ends with it. */
export async function job(start: Any, method: string, args: Any = {}, onHost?: (host: Host) => void, code?: URL): Promise<Any> {
  const host = new Host(code);
  onHost?.(host);
  try {
    await host.call("start", start);
    return await host.call(method, args);
  } finally {
    host.close();
  }
}
