# HTTP Requests

```ts api
export interface PluginApis { http: Http }
export type Http = {
  /** The requests of every .http file. */
  requests(): Promise<HttpRequest[]>;
  /** Sends one of those, with its variables filled in, or any other. */
  send(request: HttpRequest | { method: string; url: string; headers?: Record<string, string>; body?: string }): Promise<HttpAnswer>;
  /** The environment that is picked. */
  readonly environment: State<string | undefined>;
  /** Changes what is sent, such as adding a signature. `text` is the body, to read only. */
  before(run: (request: OutgoingRequest) => OutgoingRequest | Promise<OutgoingRequest>): Off;
};
export type HttpRequest = { name?: string; method: string; url: string; path: string; line: number };
export type OutgoingRequest = { method: string; url: string; headers: [string, string][]; text: string };
export type HttpAnswer = { url: string; status: number; headers: [string, string][]; body: Uint8Array; time: number };
```

## Example: a header on every request

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.plugins.use("http").before((request) => ({ ...request, headers: [...request.headers, ["X-From", "brisa"]] }));
});
```
