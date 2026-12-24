# HTTP Requests

```ts api
export interface PluginApis { http: Http }
export interface Http {
  /** The requests of every .http file. */
  requests(): Promise<HttpRequest[]>;
  send(request: HttpRequest | { method: string; url: string; headers?: Record<string, string>; body?: string }): Promise<HttpAnswer>;
  readonly environment: State<string | undefined>;
  /** Fills in `{{$name}}` in any request. */
  addVariable(name: string, value: () => string | Promise<string>): Off;
  /** Changes what is sent, such as adding a signature. */
  before(run: (request: OutgoingRequest) => OutgoingRequest | Promise<OutgoingRequest>): Off;
  /** Another way to show an answer, as a tab. */
  addView(view: { id: string; title: string; when: (answer: HttpAnswer) => boolean; render: ComponentType<{ answer: HttpAnswer }> }): Off;
  onAnswer(run: (answer: HttpAnswer) => void): Off;
}
export interface HttpRequest { id: string; name?: string; method: string; url: string; path: string; line: number }
export interface OutgoingRequest { method: string; url: string; headers: [string, string][]; body: Uint8Array }
export interface HttpAnswer { request: OutgoingRequest; status: number; headers: [string, string][]; body: Uint8Array; time: number }
```

```rust api
impl Brisa { pub fn http(&self) -> Result<Http>; }
impl Http {
    pub fn requests(&self) -> Result<Vec<HttpRequest>>;
    pub fn send(&self, id: &str) -> Result<HttpAnswer>;
    pub fn environment(&self) -> State<Option<String>>;
    pub fn add_variable(&self, name: &str, value: impl Fn() -> Result<String> + 'static) -> Off;
    pub fn before(&self, run: impl Fn(Request) -> Result<Request> + 'static) -> Off;
    pub fn add_view(&self, id: &str, title: &str, draw: impl Fn(&HttpAnswer) -> Option<View> + 'static) -> Off;
    pub fn on_answer(&self, run: impl Fn(HttpAnswer) -> Result<()> + 'static) -> Off;
}
pub struct HttpRequest { pub id: String, pub name: Option<String>, pub method: String, pub url: String, pub path: String, pub line: u32 }
pub struct HttpAnswer { pub request: Request, pub status: u16, pub headers: Vec<(String, String)>, pub body: Vec<u8>, pub time: f64 }
```

`Request` is the one of [net](../api/net.md).

## Example: a header on every request

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    brisa.http()?.before(|mut request| {
        request.headers.push(("X-From".into(), "brisa".into()));
        Ok(request)
    });
    Ok(())
}
```
