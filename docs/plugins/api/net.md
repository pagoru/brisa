# Network

`fetch` goes through Brisa's core: no CORS, the system's proxy, and only the hosts in the permission `net`.

```ts api
export interface Brisa { readonly net: Net }
export interface Net {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  socket(url: string): Promise<Socket>;
  /** Saves it, with progress in Background Tasks. `sha256` is checked. */
  download(url: string, path: string, options?: { sha256?: string }): Promise<void>;
  /** Servers that listen on this computer. */
  ports(): Promise<{ port: number; program: string }[]>;
  /** Answers on 127.0.0.1, at a free port when none is given. */
  serve(answer: (request: Request) => Response | Promise<Response>, port?: number): Promise<{ port: number; stop: Off }>;
}
export interface Socket {
  send(data: string | Uint8Array): void;
  onMessage(run: (data: string | Uint8Array) => void): Off;
  onClose(run: () => void): Off;
  close(): void;
}
```

```rust api
impl Brisa { pub fn net(&self) -> Net; }
impl Net {
    pub fn get(&self, url: &str) -> Result<Response>;
    pub fn fetch(&self, request: Request) -> Result<Response>;
    pub fn socket(&self, url: &str) -> Result<Socket>;
    pub fn download(&self, url: &str, path: &str, sha256: Option<&str>) -> Result<()>;
    pub fn ports(&self) -> Result<Vec<Port>>;
}
pub struct Request { pub method: String, pub url: String, pub headers: Vec<(String, String)>, pub body: Vec<u8> }
pub struct Response { pub status: u16, pub headers: Vec<(String, String)>, pub body: Vec<u8> }
impl Response {
    pub fn text(&self) -> String;
    pub fn json<T: DeserializeOwned>(&self) -> Result<T>;
}
pub struct Port { pub port: u16, pub program: String }
impl Socket {
    pub fn send(&self, text: &str) -> Result<()>;
    pub fn on_message(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off;
    pub fn close(&self);
}
```

In Rust, `std::net` works for the same hosts, for protocols of databases and the like. TLS then comes from a crate that builds for WASI.

## Example: is the site up

```tsx
import { plugin } from "@brisa/api";

export default plugin(async (brisa) => {
  const response = await brisa.net.fetch("https://status.example.com/api.json");
  const { ok } = await response.json() as { ok: boolean };
  if (!ok) brisa.dialogs.toast("The site is down", { tone: "bad" });
});
```

```rust
use brisa_api::prelude::*;

#[derive(Deserialize)]
struct Status {
    ok: bool,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let status: Status = brisa.net().get("https://status.example.com/api.json")?.json()?;
    if !status.ok {
        brisa.dialogs().toast("The site is down", Tone::Bad);
    }
    Ok(())
}
```
