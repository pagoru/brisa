/** JSON-RPC with one language server. It knows nothing of Tauri or the editor, so it can be tested alone. */

type Waiting = { resolve: (result: any) => void; reject: (error: Error) => void };

/** The server knows more about the names than when it was last asked. A question in form, but it only wants to be heard. */
export const REFRESH = "workspace/semanticTokens/refresh";

export class LspClient {
  private next = 0;
  private waiting = new Map<number, Waiting>();
  private closed?: Error;

  constructor(
    private readonly send: (message: string) => void,
    private readonly onNotification: (method: string, params: any) => void,
    private readonly configuration: (section: string) => unknown = () => null,
  ) {}

  request<T>(method: string, params: unknown): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = ++this.next;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  }

  notify(method: string, params: unknown) {
    if (!this.closed) this.send(JSON.stringify({ jsonrpc: "2.0", method, params }));
  }

  receive(text: string) {
    const { id, method, params, result, error } = JSON.parse(text);
    if (method === undefined) {
      const waiting = this.waiting.get(id);
      this.waiting.delete(id);
      if (error) waiting?.reject(new Error(error.message));
      else waiting?.resolve(result);
    } else if (id === undefined) this.onNotification(method, params);
    else {
      this.answer(id, method, params);
      if (method === REFRESH) this.onNotification(method, params);
    }
  }

  /** Servers ask things too, and some wait for the answer before they go on. */
  private answer(id: unknown, method: string, params: any) {
    const known: Record<string, unknown> = {
      "workspace/configuration": (params?.items ?? []).map((item: { section?: string }) => this.configuration(item.section ?? "") ?? null),
      "client/registerCapability": null,
      "client/unregisterCapability": null,
      "window/workDoneProgress/create": null,
      [REFRESH]: null,
    };
    const reply = method in known ? { result: known[method] } : { error: { code: -32601, message: `Not supported: ${method}` } };
    this.send(JSON.stringify({ jsonrpc: "2.0", id, ...reply }));
  }

  /** The server is gone: what was asked gets no answer. */
  close(reason: string) {
    this.closed = new Error(reason);
    for (const { reject } of this.waiting.values()) reject(this.closed);
    this.waiting.clear();
  }
}
